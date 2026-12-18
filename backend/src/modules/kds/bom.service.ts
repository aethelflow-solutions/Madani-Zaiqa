import { randomUUID } from 'node:crypto';
import type {
  BomIngredient,
  BomMovementType,
  BomReceiveBody,
  BomStockMovement,
  BomUnit,
  BomWastageBody,
  MenuItemRecipeLine,
} from '@kitchenroof/shared-contracts';
import type { DbClient } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { appendOutboxEvent, type RealtimeHub } from '../realtime/realtime.hub.js';
import type { StaffActionClaims, StaffPinService } from './staff-pin.service.js';

interface BomIngredientRow {
  id: string;
  kitchen_id: string;
  sku_code: string;
  name: string;
  unit: BomUnit;
  current_stock_milli: number;
  auto86_threshold_milli: number;
  reorder_level_milli: number;
  unit_cost_paise_per_unit: number;
  barcode_ean: string | null;
  linked_ingredient_key: string | null;
  is_auto86_triggered: number;
  updated_at: string;
}

interface RecipeRow {
  id: string;
  kitchen_id: string;
  menu_item_id: string;
  modifier_option_id: string | null;
  ingredient_id: string;
  quantity_milli: number;
  prep_loss_bps: number;
}

interface MovementRow {
  id: string;
  kitchen_id: string;
  ingredient_id: string;
  ingredient_name: string;
  order_id: string | null;
  movement_type: BomMovementType;
  delta_milli: number;
  balance_after_milli: number;
  unit_cost_paise_per_unit: number;
  total_cost_paise: number;
  reason_code: string | null;
  supplier_invoice_ref: string | null;
  notes: string | null;
  actor_staff_id: string | null;
  created_at: string;
}

export class BomService {
  constructor(
    private readonly db: DbClient,
    private readonly realtimeHub: RealtimeHub,
    private readonly staffPinService: StaffPinService,
  ) {}

  public listBom(
    kitchenId: string,
    lowStockOnly = false,
  ): {
    ingredients: BomIngredient[];
    recipes: MenuItemRecipeLine[];
    recentMovements: BomStockMovement[];
  } {
    const ingRows = this.db.queryAll<BomIngredientRow>(
      `SELECT * FROM bom_ingredients
       WHERE kitchen_id = ?
       ${lowStockOnly ? 'AND current_stock_milli <= reorder_level_milli' : ''}
       ORDER BY (current_stock_milli <= reorder_level_milli) DESC, name ASC`,
      [kitchenId],
    );

    const recipeRows = this.db.queryAll<RecipeRow>(
      `SELECT * FROM menu_item_recipes WHERE kitchen_id = ? ORDER BY menu_item_id ASC`,
      [kitchenId],
    );

    const movRows = this.db.queryAll<MovementRow>(
      `SELECT m.*, i.name AS ingredient_name
       FROM bom_stock_movements m
       JOIN bom_ingredients i ON i.id = m.ingredient_id
       WHERE m.kitchen_id = ?
       ORDER BY m.created_at DESC
       LIMIT 40`,
      [kitchenId],
    );

    return {
      ingredients: ingRows.map((r) => this.mapIngredient(r)),
      recipes: recipeRows.map((r) => ({
        id: r.id,
        kitchenId: r.kitchen_id,
        menuItemId: r.menu_item_id,
        modifierOptionId: r.modifier_option_id,
        ingredientId: r.ingredient_id,
        quantityMilli: r.quantity_milli,
        prepLossBps: r.prep_loss_bps,
      })),
      recentMovements: movRows.map((m) => ({
        id: m.id,
        kitchenId: m.kitchen_id,
        ingredientId: m.ingredient_id,
        ingredientName: m.ingredient_name,
        orderId: m.order_id,
        movementType: m.movement_type,
        deltaMilli: m.delta_milli,
        balanceAfterMilli: m.balance_after_milli,
        unitCostPaisePerUnit: m.unit_cost_paise_per_unit,
        totalCostPaise: m.total_cost_paise,
        reasonCode: m.reason_code,
        supplierInvoiceRef: m.supplier_invoice_ref,
        notes: m.notes,
        actorStaffId: m.actor_staff_id,
        createdAt: m.created_at,
      })),
    };
  }

  public listIngredients(kitchenId: string): BomIngredient[] {
    const rows = this.db.queryAll<BomIngredientRow>(
      `SELECT * FROM bom_ingredients WHERE kitchen_id = ? ORDER BY name ASC`,
      [kitchenId],
    );
    return rows.map((r) => this.mapIngredient(r));
  }

  public deductOrderBomTx(
    tx: DbClient,
    params: {
      orderId: string;
      kitchenId: string;
      correlationId: string;
      actorStaffId?: string | null;
      nowIso?: string;
    },
  ): { triggeredAuto86ItemIds: string[] } {
    // Idempotency guard: never deduct BOM twice for the same order
    const existingDeduct = tx.queryOne<{ id: string }>(
      `SELECT id FROM bom_stock_movements WHERE order_id = ? AND movement_type = 'ORDER_DEDUCT' LIMIT 1`,
      [params.orderId],
    );
    if (existingDeduct) {
      return { triggeredAuto86ItemIds: [] };
    }

    const orderItems = tx.queryAll<{
      menu_item_id: string;
      quantity: number;
      selected_modifiers_json: string;
    }>(
      `SELECT menu_item_id, quantity, selected_modifiers_json FROM order_items WHERE order_id = ?`,
      [params.orderId],
    );

    const demandByIngredient = new Map<string, number>();

    for (const oi of orderItems) {
      const selectedMods = JSON.parse(oi.selected_modifiers_json) as Array<{ optionId?: string }>;
      const modIds = selectedMods.map((m) => m.optionId).filter((v): v is string => Boolean(v));

      const recipes = tx.queryAll<RecipeRow>(
        `SELECT * FROM menu_item_recipes WHERE kitchen_id = ? AND menu_item_id = ?`,
        [params.kitchenId, oi.menu_item_id],
      );

      for (const rec of recipes) {
        if (rec.modifier_option_id && !modIds.includes(rec.modifier_option_id)) {
          continue;
        }
        const rawRequired = rec.quantity_milli * oi.quantity;
        const grossRequired =
          rawRequired + Math.floor((rawRequired * rec.prep_loss_bps) / 10_000);
        demandByIngredient.set(
          rec.ingredient_id,
          (demandByIngredient.get(rec.ingredient_id) ?? 0) + grossRequired,
        );
      }
    }

    if (demandByIngredient.size === 0) {
      return { triggeredAuto86ItemIds: [] };
    }

    const nowIso = params.nowIso ?? new Date().toISOString();
    const triggeredAuto86ItemIds = new Set<string>();

    for (const [ingredientId, grossRequiredMilli] of demandByIngredient.entries()) {
      const ing = tx.queryOne<BomIngredientRow>(
        `SELECT * FROM bom_ingredients WHERE id = ?`,
        [ingredientId],
      );
      if (!ing || grossRequiredMilli <= 0) {
        continue;
      }

      const prevStock = ing.current_stock_milli;
      const actualDeduct = Math.min(prevStock, grossRequiredMilli);
      const nextStock = prevStock - actualDeduct;
      const costPaise = Math.round((actualDeduct * ing.unit_cost_paise_per_unit) / 1000);
      const shouldAuto86 = nextStock <= ing.auto86_threshold_milli;

      tx.execute(
        `UPDATE bom_ingredients
         SET current_stock_milli = ?,
             is_auto86_triggered = CASE WHEN ? THEN 1 ELSE is_auto86_triggered END,
             updated_at = ?
         WHERE id = ?`,
        [nextStock, shouldAuto86 ? 1 : 0, nowIso, ing.id],
      );

      tx.execute(
        `INSERT INTO bom_stock_movements (
          id, kitchen_id, ingredient_id, order_id, movement_type,
          delta_milli, balance_after_milli, unit_cost_paise_per_unit, total_cost_paise,
          reason_code, supplier_invoice_ref, notes, actor_staff_id, mutation_id, created_at
        ) VALUES (?, ?, ?, ?, 'ORDER_DEDUCT', ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`,
        [
          `bmv_${randomUUID()}`,
          params.kitchenId,
          ing.id,
          params.orderId,
          -actualDeduct,
          nextStock,
          ing.unit_cost_paise_per_unit,
          costPaise,
          `Order BOM deduction (${actualDeduct / 1000} ${ing.unit})`,
          params.actorStaffId ?? null,
          `order:${params.orderId}:${ing.id}`,
          nowIso,
        ],
      );

      appendOutboxEvent(tx, {
        eventType: 'BOM_STOCK_UPDATED',
        aggregateType: 'BOM_INGREDIENT',
        aggregateId: ing.id,
        kitchenId: params.kitchenId,
        orderId: params.orderId,
        correlationId: params.correlationId,
        payload: {
          kitchenId: params.kitchenId,
          ingredientId: ing.id,
          ingredientKey: ing.linked_ingredient_key,
          name: ing.name,
          previousStockMilli: prevStock,
          newStockMilli: nextStock,
          auto86ThresholdMilli: ing.auto86_threshold_milli,
          movementType: 'ORDER_DEDUCT',
          auto86Triggered: shouldAuto86,
          updatedAt: nowIso,
        },
      });

      if (shouldAuto86) {
        const affected = this.cascadeAuto86ForIngredientTx(tx, {
          ingredient: ing,
          isAvailable: false,
          reason: `Ingredient out of stock: ${ing.name}`,
          correlationId: params.correlationId,
          nowIso,
        });
        for (const id of affected.menuItemIds) {
          triggeredAuto86ItemIds.add(id);
        }
      }
    }

    return { triggeredAuto86ItemIds: [...triggeredAuto86ItemIds] };
  }

  public async receiveStock(
    body: BomReceiveBody,
    staff: StaffActionClaims,
    correlationId: string,
  ): Promise<{ ingredient: BomIngredient; restoredMenuItemIds: string[]; idempotentReplay: boolean }> {
    const nowIso = new Date().toISOString();
    const result = this.db.withTransaction((tx) => {
      if (body.mutationId) {
        const replay = tx.queryOne<{ ingredient_id: string }>(
          `SELECT ingredient_id FROM bom_stock_movements WHERE kitchen_id = ? AND mutation_id = ?`,
          [body.kitchenId, body.mutationId],
        );
        if (replay) {
          const current = tx.queryOne<BomIngredientRow>(
            `SELECT * FROM bom_ingredients WHERE id = ?`,
            [replay.ingredient_id],
          )!;
          return {
            ingredient: this.mapIngredient(current),
            restoredMenuItemIds: [],
            idempotentReplay: true,
          };
        }
      }

      const ing = body.ingredientId
        ? tx.queryOne<BomIngredientRow>(
            `SELECT * FROM bom_ingredients WHERE id = ? AND kitchen_id = ?`,
            [body.ingredientId, body.kitchenId],
          )
        : tx.queryOne<BomIngredientRow>(
            `SELECT * FROM bom_ingredients WHERE kitchen_id = ? AND barcode_ean = ?`,
            [body.kitchenId, body.barcodeEan ?? ''],
          );

      if (!ing) {
        throw new AppError(
          'NOT_FOUND',
          `BOM ingredient ${body.ingredientId ?? body.barcodeEan ?? 'unknown'} not found in kitchen.`,
          404,
        );
      }

      const prevStock = ing.current_stock_milli;
      const nextStock = prevStock + body.quantityMilli;
      const incomingCost = body.unitCostPaisePerUnit ?? ing.unit_cost_paise_per_unit;
      // Weighted-average unit cost per 1000 milliUnits in integer paise
      const prevValue = Math.round((prevStock * ing.unit_cost_paise_per_unit) / 1000);
      const addValue = Math.round((body.quantityMilli * incomingCost) / 1000);
      const nextUnitCost =
        nextStock > 0
          ? Math.max(1, Math.round(((prevValue + addValue) * 1000) / nextStock))
          : incomingCost;
      const clearAuto86 = nextStock > ing.auto86_threshold_milli;

      tx.execute(
        `UPDATE bom_ingredients
         SET current_stock_milli = ?,
             unit_cost_paise_per_unit = ?,
             is_auto86_triggered = CASE WHEN ? THEN 0 ELSE is_auto86_triggered END,
             updated_at = ?
         WHERE id = ?`,
        [nextStock, nextUnitCost, clearAuto86 ? 1 : 0, nowIso, ing.id],
      );

      tx.execute(
        `INSERT INTO bom_stock_movements (
          id, kitchen_id, ingredient_id, order_id, movement_type,
          delta_milli, balance_after_milli, unit_cost_paise_per_unit, total_cost_paise,
          reason_code, supplier_invoice_ref, notes, actor_staff_id, mutation_id, created_at
        ) VALUES (?, ?, ?, NULL, 'RECEIVE', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
        [
          `bmv_${randomUUID()}`,
          body.kitchenId,
          ing.id,
          body.quantityMilli,
          nextStock,
          incomingCost,
          addValue,
          body.supplierInvoiceRef ?? null,
          body.notes ?? `Stock received (${body.quantityMilli / 1000} ${ing.unit})`,
          staff.staffId,
          body.mutationId ?? null,
          nowIso,
        ],
      );

      this.staffPinService.recordAuditLog(tx, {
        kitchenId: body.kitchenId,
        staffId: staff.staffId,
        staffName: staff.staffName,
        staffRole: staff.role,
        deviceId: staff.deviceId,
        actionType: 'BOM_RECEIVE',
        targetType: 'BOM_INGREDIENT',
        targetId: ing.id,
        reason: body.supplierInvoiceRef ?? `Received +${body.quantityMilli / 1000} ${ing.unit}`,
        mutationId: body.mutationId ? `aud_rcv:${body.mutationId}` : null,
        occurredAt: nowIso,
      });

      appendOutboxEvent(tx, {
        eventType: 'BOM_STOCK_UPDATED',
        aggregateType: 'BOM_INGREDIENT',
        aggregateId: ing.id,
        kitchenId: body.kitchenId,
        correlationId,
        payload: {
          kitchenId: body.kitchenId,
          ingredientId: ing.id,
          ingredientKey: ing.linked_ingredient_key,
          name: ing.name,
          previousStockMilli: prevStock,
          newStockMilli: nextStock,
          auto86ThresholdMilli: ing.auto86_threshold_milli,
          movementType: 'RECEIVE',
          auto86Triggered: !clearAuto86 && ing.is_auto86_triggered === 1,
          updatedAt: nowIso,
        },
      });

      let restoredMenuItemIds: string[] = [];
      if (clearAuto86 && (ing.is_auto86_triggered === 1 || prevStock <= ing.auto86_threshold_milli)) {
        const restored = this.restoreAuto86IfHealthyTx(tx, {
          ingredient: { ...ing, current_stock_milli: nextStock, is_auto86_triggered: 0 },
          correlationId,
          nowIso,
        });
        restoredMenuItemIds = restored.menuItemIds;
      }

      const refreshed = tx.queryOne<BomIngredientRow>(
        `SELECT * FROM bom_ingredients WHERE id = ?`,
        [ing.id],
      )!;
      return {
        ingredient: this.mapIngredient(refreshed),
        restoredMenuItemIds,
        idempotentReplay: false,
      };
    });

    await this.realtimeHub.flushOutbox();
    return result;
  }

  public async recordWastage(
    body: BomWastageBody,
    staff: StaffActionClaims,
    correlationId: string,
  ): Promise<{
    ingredient: BomIngredient;
    auto86Triggered: boolean;
    affectedMenuItemIds: string[];
    idempotentReplay: boolean;
  }> {
    const nowIso = new Date().toISOString();
    const result = this.db.withTransaction((tx) => {
      if (body.mutationId) {
        const replay = tx.queryOne<{ ingredient_id: string }>(
          `SELECT ingredient_id FROM bom_stock_movements WHERE kitchen_id = ? AND mutation_id = ?`,
          [body.kitchenId, body.mutationId],
        );
        if (replay) {
          const current = tx.queryOne<BomIngredientRow>(
            `SELECT * FROM bom_ingredients WHERE id = ?`,
            [replay.ingredient_id],
          )!;
          return {
            ingredient: this.mapIngredient(current),
            auto86Triggered: current.is_auto86_triggered === 1,
            affectedMenuItemIds: [],
            idempotentReplay: true,
          };
        }
      }

      const ing = tx.queryOne<BomIngredientRow>(
        `SELECT * FROM bom_ingredients WHERE id = ? AND kitchen_id = ?`,
        [body.ingredientId, body.kitchenId],
      );
      if (!ing) {
        throw new AppError('NOT_FOUND', `BOM ingredient ${body.ingredientId} not found.`, 404);
      }

      if (ing.current_stock_milli < body.quantityMilli) {
        throw new AppError(
          'INSUFFICIENT_BOM_STOCK',
          `Cannot log ${body.quantityMilli / 1000} ${ing.unit} wastage; only ${ing.current_stock_milli / 1000} ${ing.unit} on hand.`,
          409,
        );
      }

      const prevStock = ing.current_stock_milli;
      const nextStock = prevStock - body.quantityMilli;
      const costPaise = Math.round((body.quantityMilli * ing.unit_cost_paise_per_unit) / 1000);
      const shouldAuto86 = nextStock <= ing.auto86_threshold_milli;

      tx.execute(
        `UPDATE bom_ingredients
         SET current_stock_milli = ?,
             is_auto86_triggered = CASE WHEN ? THEN 1 ELSE is_auto86_triggered END,
             updated_at = ?
         WHERE id = ?`,
        [nextStock, shouldAuto86 ? 1 : 0, nowIso, ing.id],
      );

      tx.execute(
        `INSERT INTO bom_stock_movements (
          id, kitchen_id, ingredient_id, order_id, movement_type,
          delta_milli, balance_after_milli, unit_cost_paise_per_unit, total_cost_paise,
          reason_code, supplier_invoice_ref, notes, actor_staff_id, mutation_id, created_at
        ) VALUES (?, ?, ?, NULL, 'WASTAGE', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        [
          `bmv_${randomUUID()}`,
          body.kitchenId,
          ing.id,
          -body.quantityMilli,
          nextStock,
          ing.unit_cost_paise_per_unit,
          costPaise,
          body.reasonCode,
          body.notes ?? `Wastage: ${body.reasonCode}`,
          staff.staffId,
          body.mutationId ?? null,
          nowIso,
        ],
      );

      this.staffPinService.recordAuditLog(tx, {
        kitchenId: body.kitchenId,
        staffId: staff.staffId,
        staffName: staff.staffName,
        staffRole: staff.role,
        deviceId: staff.deviceId,
        actionType: 'BOM_WASTAGE',
        targetType: 'BOM_INGREDIENT',
        targetId: ing.id,
        reason: `${body.reasonCode}${body.notes ? `: ${body.notes}` : ''}`,
        metadata: { quantityMilli: body.quantityMilli, costPaise },
        mutationId: body.mutationId ? `aud_wst:${body.mutationId}` : null,
        occurredAt: nowIso,
      });

      appendOutboxEvent(tx, {
        eventType: 'BOM_STOCK_UPDATED',
        aggregateType: 'BOM_INGREDIENT',
        aggregateId: ing.id,
        kitchenId: body.kitchenId,
        correlationId,
        payload: {
          kitchenId: body.kitchenId,
          ingredientId: ing.id,
          ingredientKey: ing.linked_ingredient_key,
          name: ing.name,
          previousStockMilli: prevStock,
          newStockMilli: nextStock,
          auto86ThresholdMilli: ing.auto86_threshold_milli,
          movementType: 'WASTAGE',
          auto86Triggered: shouldAuto86,
          updatedAt: nowIso,
        },
      });

      let affectedMenuItemIds: string[] = [];
      if (shouldAuto86) {
        affectedMenuItemIds = this.cascadeAuto86ForIngredientTx(tx, {
          ingredient: ing,
          isAvailable: false,
          reason: `Ingredient out of stock (${body.reasonCode}): ${ing.name}`,
          correlationId,
          nowIso,
        }).menuItemIds;
      }

      const refreshed = tx.queryOne<BomIngredientRow>(
        `SELECT * FROM bom_ingredients WHERE id = ?`,
        [ing.id],
      )!;
      return {
        ingredient: this.mapIngredient(refreshed),
        auto86Triggered: shouldAuto86,
        affectedMenuItemIds,
        idempotentReplay: false,
      };
    });

    await this.realtimeHub.flushOutbox();
    return result;
  }

  private cascadeAuto86ForIngredientTx(
    tx: DbClient,
    params: {
      ingredient: BomIngredientRow;
      isAvailable: boolean;
      reason: string | null;
      correlationId: string;
      nowIso: string;
    },
  ): { menuItemIds: string[]; modifierOptionIds: string[]; comboIds: string[] } {
    const availInt = params.isAvailable ? 1 : 0;
    const ing = params.ingredient;

    const recipeItems = tx.queryAll<{ menu_item_id: string; modifier_option_id: string | null }>(
      `SELECT menu_item_id, modifier_option_id FROM menu_item_recipes WHERE ingredient_id = ?`,
      [ing.id],
    );

    const directKeyItems = ing.linked_ingredient_key
      ? tx.queryAll<{ id: string }>(
          `SELECT id FROM menu_items WHERE kitchen_id = ? AND ingredient_key = ?`,
          [ing.kitchen_id, ing.linked_ingredient_key],
        )
      : [];

    const directKeyMods = ing.linked_ingredient_key
      ? tx.queryAll<{ id: string }>(
          `SELECT mo.id FROM modifier_options mo
           JOIN modifier_groups mg ON mg.id = mo.group_id
           JOIN menu_items mi ON mi.id = mg.menu_item_id
           WHERE mi.kitchen_id = ? AND mo.ingredient_key = ?`,
          [ing.kitchen_id, ing.linked_ingredient_key],
        )
      : [];

    const directKeyCombos = ing.linked_ingredient_key
      ? tx.queryAll<{ id: string }>(
          `SELECT co.id FROM combo_offers co
           JOIN menu_items mi ON mi.id = co.menu_item_id
           WHERE mi.kitchen_id = ? AND co.ingredient_key = ?`,
          [ing.kitchen_id, ing.linked_ingredient_key],
        )
      : [];

    const menuItemIds = new Set<string>();
    const modifierOptionIds = new Set<string>();

    for (const r of recipeItems) {
      if (r.modifier_option_id) {
        modifierOptionIds.add(r.modifier_option_id);
      } else {
        menuItemIds.add(r.menu_item_id);
      }
    }
    for (const d of directKeyItems) {
      menuItemIds.add(d.id);
    }
    for (const m of directKeyMods) {
      modifierOptionIds.add(m.id);
    }
    const comboIds = directKeyCombos.map((c) => c.id);

    for (const miId of menuItemIds) {
      tx.execute(
        `UPDATE menu_items SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?, updated_at = ?
         WHERE id = ?`,
        [availInt, params.reason, params.nowIso, params.nowIso, miId],
      );
    }
    for (const moId of modifierOptionIds) {
      tx.execute(
        `UPDATE modifier_options SET is_available = ?, auto86_reason = ?, auto86_updated_at = ? WHERE id = ?`,
        [availInt, params.reason, params.nowIso, moId],
      );
    }
    for (const coId of comboIds) {
      tx.execute(
        `UPDATE combo_offers SET is_available = ?, auto86_reason = ?, auto86_updated_at = ? WHERE id = ?`,
        [availInt, params.reason, params.nowIso, coId],
      );
    }

    const menuList = [...menuItemIds];
    const modList = [...modifierOptionIds];
    if (menuList.length > 0 || modList.length > 0 || comboIds.length > 0) {
      appendOutboxEvent(tx, {
        eventType: 'INVENTORY_86_UPDATED',
        aggregateType: 'INVENTORY',
        aggregateId: ing.id,
        kitchenId: ing.kitchen_id,
        correlationId: params.correlationId,
        payload: {
          targetType: 'INGREDIENT_KEY',
          targetId: ing.linked_ingredient_key ?? ing.id,
          affectedMenuItemIds: menuList,
          affectedModifierOptionIds: modList,
          affectedComboIds: comboIds,
          isAvailable: params.isAvailable,
          reason: params.reason,
          auto86UpdatedAt: params.nowIso,
        },
      });
    }

    return { menuItemIds: menuList, modifierOptionIds: modList, comboIds };
  }

  private restoreAuto86IfHealthyTx(
    tx: DbClient,
    params: { ingredient: BomIngredientRow; correlationId: string; nowIso: string },
  ): { menuItemIds: string[]; modifierOptionIds: string[]; comboIds: string[] } {
    const ing = params.ingredient;
    const candidateRecipes = tx.queryAll<{ menu_item_id: string }>(
      `SELECT DISTINCT menu_item_id FROM menu_item_recipes WHERE ingredient_id = ? AND modifier_option_id IS NULL`,
      [ing.id],
    );
    const keyItems = ing.linked_ingredient_key
      ? tx.queryAll<{ id: string }>(
          `SELECT id FROM menu_items WHERE kitchen_id = ? AND ingredient_key = ?`,
          [ing.kitchen_id, ing.linked_ingredient_key],
        )
      : [];

    const candidates = new Set<string>([
      ...candidateRecipes.map((r) => r.menu_item_id),
      ...keyItems.map((k) => k.id),
    ]);

    const restoredMenuItemIds: string[] = [];
    for (const menuItemId of candidates) {
      const mi = tx.queryOne<{ is_available: number; surge_paused: number }>(
        `SELECT is_available, surge_paused FROM menu_items WHERE id = ?`,
        [menuItemId],
      );
      if (!mi || mi.is_available === 1 || mi.surge_paused === 1) {
        continue;
      }

      const depletedDeps = tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt
         FROM menu_item_recipes r
         JOIN bom_ingredients b ON b.id = r.ingredient_id
         WHERE r.menu_item_id = ? AND r.modifier_option_id IS NULL
           AND b.current_stock_milli <= b.auto86_threshold_milli`,
        [menuItemId],
      );
      if ((depletedDeps?.cnt ?? 0) > 0) {
        continue;
      }

      tx.execute(
        `UPDATE menu_items SET is_available = 1, auto86_reason = NULL, auto86_updated_at = ?, updated_at = ?
         WHERE id = ?`,
        [params.nowIso, params.nowIso, menuItemId],
      );
      restoredMenuItemIds.push(menuItemId);
    }

    // Restore linked modifier options whose BOM/key dependencies are now healthy
    const modRecipes = tx.queryAll<{ modifier_option_id: string }>(
      `SELECT DISTINCT modifier_option_id FROM menu_item_recipes
       WHERE ingredient_id = ? AND modifier_option_id IS NOT NULL`,
      [ing.id],
    );
    const keyMods = ing.linked_ingredient_key
      ? tx.queryAll<{ id: string }>(
          `SELECT mo.id FROM modifier_options mo
           JOIN modifier_groups mg ON mg.id = mo.group_id
           JOIN menu_items mi ON mi.id = mg.menu_item_id
           WHERE mi.kitchen_id = ? AND mo.ingredient_key = ?`,
          [ing.kitchen_id, ing.linked_ingredient_key],
        )
      : [];
    const modCandidates = new Set<string>([
      ...modRecipes.map((r) => r.modifier_option_id),
      ...keyMods.map((k) => k.id),
    ]);
    const restoredModifierOptionIds: string[] = [];
    for (const modId of modCandidates) {
      const mo = tx.queryOne<{ is_available: number; ingredient_key: string | null }>(
        `SELECT is_available, ingredient_key FROM modifier_options WHERE id = ?`,
        [modId],
      );
      if (!mo || mo.is_available === 1) {
        continue;
      }
      const depletedModDeps = tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt
         FROM menu_item_recipes r
         JOIN bom_ingredients b ON b.id = r.ingredient_id
         WHERE r.modifier_option_id = ? AND b.current_stock_milli <= b.auto86_threshold_milli`,
        [modId],
      );
      const keyDepleted = mo.ingredient_key
        ? tx.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM bom_ingredients
             WHERE kitchen_id = ? AND linked_ingredient_key = ? AND current_stock_milli <= auto86_threshold_milli`,
            [ing.kitchen_id, mo.ingredient_key],
          )?.cnt ?? 0
        : 0;
      if ((depletedModDeps?.cnt ?? 0) > 0 || keyDepleted > 0) {
        continue;
      }
      tx.execute(
        `UPDATE modifier_options SET is_available = 1, auto86_reason = NULL, auto86_updated_at = ? WHERE id = ?`,
        [params.nowIso, modId],
      );
      restoredModifierOptionIds.push(modId);
    }

    // Restore linked combo offers whose ingredient_key stock is now healthy
    const comboCandidates = ing.linked_ingredient_key
      ? tx.queryAll<{ id: string }>(
          `SELECT co.id FROM combo_offers co
           JOIN menu_items mi ON mi.id = co.menu_item_id
           WHERE mi.kitchen_id = ? AND co.ingredient_key = ? AND co.is_available = 0`,
          [ing.kitchen_id, ing.linked_ingredient_key],
        )
      : [];
    const restoredComboIds: string[] = [];
    for (const combo of comboCandidates) {
      tx.execute(
        `UPDATE combo_offers SET is_available = 1, auto86_reason = NULL, auto86_updated_at = ? WHERE id = ?`,
        [params.nowIso, combo.id],
      );
      restoredComboIds.push(combo.id);
    }

    if (
      restoredMenuItemIds.length > 0 ||
      restoredModifierOptionIds.length > 0 ||
      restoredComboIds.length > 0
    ) {
      appendOutboxEvent(tx, {
        eventType: 'INVENTORY_86_UPDATED',
        aggregateType: 'INVENTORY',
        aggregateId: ing.id,
        kitchenId: ing.kitchen_id,
        correlationId: params.correlationId,
        payload: {
          targetType: 'INGREDIENT_KEY',
          targetId: ing.linked_ingredient_key ?? ing.id,
          affectedMenuItemIds: restoredMenuItemIds,
          affectedModifierOptionIds: restoredModifierOptionIds,
          affectedComboIds: restoredComboIds,
          isAvailable: true,
          reason: null,
          auto86UpdatedAt: params.nowIso,
        },
      });
    }

    return {
      menuItemIds: restoredMenuItemIds,
      modifierOptionIds: restoredModifierOptionIds,
      comboIds: restoredComboIds,
    };
  }

  /** Reverses BOM stock deductions when an order is cancelled prior to completion. */
  public reverseOrderBomTx(
    tx: DbClient,
    params: {
      orderId: string;
      kitchenId: string;
      correlationId: string;
      reason: string;
      actorStaffId?: string | null;
      nowIso?: string;
    },
  ): { restoredMenuItemIds: string[] } {
    const existingReversal = tx.queryOne<{ id: string }>(
      `SELECT id FROM bom_stock_movements WHERE order_id = ? AND movement_type = 'REVERSAL' LIMIT 1`,
      [params.orderId],
    );
    if (existingReversal) {
      return { restoredMenuItemIds: [] };
    }

    const deductions = tx.queryAll<{
      ingredient_id: string;
      delta_milli: number;
      unit_cost_paise_per_unit: number;
    }>(
      `SELECT ingredient_id, delta_milli, unit_cost_paise_per_unit
       FROM bom_stock_movements
       WHERE order_id = ? AND movement_type = 'ORDER_DEDUCT'`,
      [params.orderId],
    );

    const nowIso = params.nowIso ?? new Date().toISOString();
    const restoredMenuItemIds = new Set<string>();

    for (const dec of deductions) {
      const restoreQty = Math.abs(dec.delta_milli);
      if (restoreQty <= 0) {
        continue;
      }
      const ing = tx.queryOne<BomIngredientRow>(
        `SELECT * FROM bom_ingredients WHERE id = ?`,
        [dec.ingredient_id],
      );
      if (!ing) {
        continue;
      }
      const prevStock = ing.current_stock_milli;
      const nextStock = prevStock + restoreQty;
      const costPaise = Math.round((restoreQty * ing.unit_cost_paise_per_unit) / 1000);
      const clearAuto86 = nextStock > ing.auto86_threshold_milli;

      tx.execute(
        `UPDATE bom_ingredients
         SET current_stock_milli = ?,
             is_auto86_triggered = CASE WHEN ? THEN 0 ELSE is_auto86_triggered END,
             updated_at = ?
         WHERE id = ?`,
        [nextStock, clearAuto86 ? 1 : 0, nowIso, ing.id],
      );

      tx.execute(
        `INSERT INTO bom_stock_movements (
          id, kitchen_id, ingredient_id, order_id, movement_type,
          delta_milli, balance_after_milli, unit_cost_paise_per_unit, total_cost_paise,
          reason_code, supplier_invoice_ref, notes, actor_staff_id, mutation_id, created_at
        ) VALUES (?, ?, ?, ?, 'REVERSAL', ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`,
        [
          `bmv_${randomUUID()}`,
          params.kitchenId,
          ing.id,
          params.orderId,
          restoreQty,
          nextStock,
          ing.unit_cost_paise_per_unit,
          costPaise,
          params.reason,
          params.actorStaffId ?? null,
          `reversal:${params.orderId}:${ing.id}`,
          nowIso,
        ],
      );

      appendOutboxEvent(tx, {
        eventType: 'BOM_STOCK_UPDATED',
        aggregateType: 'BOM_INGREDIENT',
        aggregateId: ing.id,
        kitchenId: params.kitchenId,
        orderId: params.orderId,
        correlationId: params.correlationId,
        payload: {
          kitchenId: params.kitchenId,
          ingredientId: ing.id,
          ingredientKey: ing.linked_ingredient_key,
          name: ing.name,
          previousStockMilli: prevStock,
          newStockMilli: nextStock,
          auto86ThresholdMilli: ing.auto86_threshold_milli,
          movementType: 'REVERSAL',
          auto86Triggered: !clearAuto86 && ing.is_auto86_triggered === 1,
          updatedAt: nowIso,
        },
      });

      if (clearAuto86 && ing.is_auto86_triggered === 1) {
        const restored = this.restoreAuto86IfHealthyTx(tx, {
          ingredient: { ...ing, current_stock_milli: nextStock, is_auto86_triggered: 0 },
          correlationId: params.correlationId,
          nowIso,
        });
        for (const miId of restored.menuItemIds) {
          restoredMenuItemIds.add(miId);
        }
      }
    }

    return { restoredMenuItemIds: [...restoredMenuItemIds] };
  }

  private mapIngredient(r: BomIngredientRow): BomIngredient {
    return {
      id: r.id,
      kitchenId: r.kitchen_id,
      skuCode: r.sku_code,
      name: r.name,
      unit: r.unit,
      currentStockMilli: r.current_stock_milli,
      auto86ThresholdMilli: r.auto86_threshold_milli,
      reorderLevelMilli: r.reorder_level_milli,
      unitCostPaisePerUnit: r.unit_cost_paise_per_unit,
      barcodeEan: r.barcode_ean,
      linkedIngredientKey: r.linked_ingredient_key,
      isAuto86Triggered: r.is_auto86_triggered === 1,
      updatedAt: r.updated_at,
    };
  }
}
