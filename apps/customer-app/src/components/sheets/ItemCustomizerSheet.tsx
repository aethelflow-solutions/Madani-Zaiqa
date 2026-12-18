import { Ionicons } from '@expo/vector-icons';
import {
  type ComboUpgrade,
  type MenuItem,
  type ModifierGroup,
  type ModifierOption,
  formatInrPaise,
} from '@kitchenroof/shared-contracts';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  findNodeHandle,
} from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, type VirtualBrandTheme } from '../../theme/tokens';
import { AppModal } from '../common/AppModal';
import { AllergenPill } from '../dietary/AllergenPill';
import { FssaiMark } from '../dietary/FssaiMark';
import { MacroBadge } from '../dietary/MacroBadge';
import { SpicePill } from '../dietary/SpicePill';

export interface ItemCustomizerSubmitPayload {
  item: MenuItem;
  quantity: number;
  selectedModifierOptionIds: string[];
  comboUpgradeId: string | null;
  specialInstructions: string | null;
}

interface ItemCustomizerSheetProps {
  visible: boolean;
  item: MenuItem | null;
  brandTheme?: VirtualBrandTheme;
  onClose: () => void;
  onSubmit: (payload: ItemCustomizerSubmitPayload) => void;
}

function buildInitialSelection(item: MenuItem | null): Record<string, string[]> {
  if (!item) return {};
  const map: Record<string, string[]> = {};
  for (const group of item.modifierGroups) {
    const defaults = group.options
      .filter((opt) => opt.isDefault && opt.isAvailable)
      .slice(0, group.maxSelect)
      .map((opt) => opt.id);
    map[group.id] = defaults;
  }
  return map;
}

export function computeCustomizerTotalPaise(
  item: MenuItem,
  selectedOptionIds: string[],
  mealUpsellSelected: boolean,
  quantity: number,
): number {
  let modifierDelta = 0;
  for (const group of item.modifierGroups) {
    for (const option of group.options) {
      if (option.isAvailable && selectedOptionIds.includes(option.id)) {
        modifierDelta += option.priceDeltaPaise;
      }
    }
  }
  const comboDelta =
    mealUpsellSelected && item.comboOffer?.isAvailable
      ? item.comboOffer.bundlePriceDeltaPaise
      : 0;
  return (item.basePricePaise + modifierDelta + comboDelta) * quantity;
}

export function ItemCustomizerSheet({
  visible,
  item,
  brandTheme,
  onClose,
  onSubmit,
}: ItemCustomizerSheetProps) {
  const { palette, resolveBrand } = useTheme();
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const groupOffsetsRef = useRef<Record<string, number>>({});
  const errorHeaderRefs = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});

  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [mealUpsellSelected, setMealUpsellSelected] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [cookingNote, setCookingNote] = useState('');
  const [missingGroupIds, setMissingGroupIds] = useState<string[]>([]);

  useEffect(() => {
    if (visible && item) {
      setSelectedByGroup(buildInitialSelection(item));
      setMealUpsellSelected(false);
      setQuantity(1);
      setCookingNote('');
      setMissingGroupIds([]);
    }
  }, [visible, item?.id]);

  // Live Auto-86 sync while sheet remains open
  useEffect(() => {
    if (!item) return;
    const availableIds = new Set<string>();
    for (const group of item.modifierGroups) {
      for (const opt of group.options) {
        if (opt.isAvailable) {
          availableIds.add(opt.id);
        }
      }
    }

    setSelectedByGroup((prev) => {
      let changed = false;
      const next: Record<string, string[]> = {};
      for (const [gid, ids] of Object.entries(prev)) {
        const filtered = ids.filter((id) => availableIds.has(id));
        if (filtered.length !== ids.length) changed = true;
        next[gid] = filtered;
      }
      return changed ? next : prev;
    });

    if (item.comboOffer && !item.comboOffer.isAvailable) {
      setMealUpsellSelected(false);
    }
  }, [item]);

  const resolvedBrand = useMemo(() => {
    if (!item) return null;
    return brandTheme ?? resolveBrand(item.brandSlug, null, item.brandName, item.brandId);
  }, [brandTheme, item, resolveBrand]);

  const allSelectedOptionIds = useMemo(
    () => Object.values(selectedByGroup).flat(),
    [selectedByGroup],
  );

  const totalPaise = useMemo(() => {
    if (!item) return 0;
    return computeCustomizerTotalPaise(
      item,
      allSelectedOptionIds,
      mealUpsellSelected,
      quantity,
    );
  }, [allSelectedOptionIds, item, mealUpsellSelected, quantity]);

  const handleToggleOption = useCallback(
    (group: ModifierGroup, option: ModifierOption) => {
      if (!option.isAvailable) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);

      setMissingGroupIds((prev) => prev.filter((id) => id !== group.id));
      setSelectedByGroup((prev) => {
        const current = prev[group.id] ?? [];
        if (group.selectionType === 'SINGLE') {
          return { ...prev, [group.id]: [option.id] };
        }
        const alreadySelected = current.includes(option.id);
        if (alreadySelected) {
          return { ...prev, [group.id]: current.filter((id) => id !== option.id) };
        }
        if (current.length >= group.maxSelect) {
          return { ...prev, [group.id]: [...current.slice(1), option.id] };
        }
        return { ...prev, [group.id]: [...current, option.id] };
      });
    },
    [],
  );

  const handleToggleMeal = useCallback((combo: ComboUpgrade) => {
    if (!combo.isAvailable) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setMealUpsellSelected((prev) => !prev);
  }, []);

  const handleConfirm = useCallback(() => {
    if (!item) return;

    const missing: string[] = [];
    for (const group of item.modifierGroups) {
      const selectedCount = selectedByGroup[group.id]?.length ?? 0;
      if (selectedCount < group.minSelect) {
        missing.push(group.id);
      }
    }

    if (missing.length > 0) {
      setMissingGroupIds(missing);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => undefined,
      );
      const firstId = missing[0];
      if (firstId) {
        const yOffset = groupOffsetsRef.current[firstId];
        if (typeof yOffset === 'number') {
          scrollViewRef.current?.scrollTo({ y: Math.max(0, yOffset - 12), animated: true });
        }
        const targetView = errorHeaderRefs.current[firstId];
        if (targetView) {
          const handle = findNodeHandle(targetView);
          if (handle) {
            AccessibilityInfo.setAccessibilityFocus(handle);
          }
        }
      }
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    onSubmit({
      item,
      quantity,
      selectedModifierOptionIds: allSelectedOptionIds,
      comboUpgradeId:
        mealUpsellSelected && item.comboOffer?.isAvailable ? item.comboOffer.id : null,
      specialInstructions: cookingNote.trim() || null,
    });
    onClose();
  }, [
    allSelectedOptionIds,
    cookingNote,
    item,
    mealUpsellSelected,
    onClose,
    onSubmit,
    quantity,
    selectedByGroup,
  ]);

  if (!item || !resolvedBrand) {
    return null;
  }

  const combo = item.comboOffer;
  const ctaBg = resolvedBrand.ctaBg;
  const ctaText = resolvedBrand.ctaText;

  return (
    <AppModal visible={visible} onClose={onClose} variant="sheet">
      <View style={[styles.header, { borderBottomColor: palette.border.subtle }]}>
        <View style={styles.headerTitleRow}>
          <FssaiMark mark={item.fssaiMark} />
          <Text style={[TYPOGRAPHY.h2, styles.headerTitle, { color: palette.text.primary }]}>
            {item.name}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close customizer"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={onClose}
            style={[styles.closeBtn, { backgroundColor: palette.bg.surfaceSubtle }]}
          >
            <Ionicons name="close" size={20} color={palette.text.primary} />
          </Pressable>
        </View>
        <View style={styles.metaRow}>
          <Text style={[TYPOGRAPHY.bodyLg, { color: palette.text.primary, fontWeight: '700' }]}>
            {formatInrPaise(item.basePricePaise)}
          </Text>
          <MacroBadge macros={item.macros} />
          <SpicePill level={item.spiceLevel} />
        </View>
        {item.allergens.length > 0 ? (
          <View style={styles.allergenRow}>
            {item.allergens.map((allergen) => (
              <AllergenPill key={allergen} allergen={allergen} />
            ))}
          </View>
        ) : null}
      </View>

      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {combo ? (
          combo.isAvailable ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: mealUpsellSelected }}
              accessibilityLabel={`Make it a Meal: ${combo.title}. ${combo.includedSideName} and ${combo.includedDrinkName}. Add for ${formatInrPaise(combo.bundlePriceDeltaPaise)}, save ${formatInrPaise(combo.savingsPaise)}.`}
              onPress={() => handleToggleMeal(combo)}
              style={[
                styles.comboCard,
                {
                  backgroundColor: resolvedBrand.softBg,
                  borderColor: mealUpsellSelected
                    ? resolvedBrand.accentDecorative
                    : palette.border.subtle,
                  borderWidth: mealUpsellSelected ? 2 : 1,
                },
              ]}
            >
              <View style={styles.comboTopRow}>
                <View style={styles.comboBadgeRow}>
                  <Text style={[TYPOGRAPHY.micro, { color: resolvedBrand.softText }]}>
                    MAKE IT A MEAL • SAVE {formatInrPaise(combo.savingsPaise)}
                  </Text>
                  <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
                    {combo.title}
                  </Text>
                  <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                    + {combo.includedSideName} + {combo.includedDrinkName}
                  </Text>
                </View>
                <View
                  style={[
                    styles.comboToggle,
                    {
                      backgroundColor: mealUpsellSelected ? ctaBg : palette.bg.surface,
                      borderColor: mealUpsellSelected ? ctaBg : palette.border.control,
                    },
                  ]}
                >
                  <Ionicons
                    name={mealUpsellSelected ? 'checkmark' : 'add'}
                    size={16}
                    color={mealUpsellSelected ? ctaText : palette.text.primary}
                  />
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: mealUpsellSelected ? ctaText : palette.text.primary,
                        fontWeight: '700',
                      },
                    ]}
                  >
                    {mealUpsellSelected ? 'Added' : `+${formatInrPaise(combo.bundlePriceDeltaPaise)}`}
                  </Text>
                </View>
              </View>
              <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                Combo price: +{formatInrPaise(combo.bundlePriceDeltaPaise)} (Worth{' '}
                {formatInrPaise(combo.standaloneTotalPaise)})
              </Text>
            </Pressable>
          ) : (
            <View
              style={[
                styles.comboUnavailableCard,
                { backgroundColor: palette.bg.surfaceSubtle, borderColor: palette.border.subtle },
              ]}
            >
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.disabled }]}>
                Meal upgrade unavailable right now
              </Text>
            </View>
          )
        ) : null}

        {item.modifierGroups.map((group) => {
          const isRequired = group.minSelect >= 1;
          const isMissing = missingGroupIds.includes(group.id);
          const selectedIds = selectedByGroup[group.id] ?? [];

          return (
            <View
              key={group.id}
              onLayout={(e) => {
                groupOffsetsRef.current[group.id] = e.nativeEvent.layout.y;
              }}
              style={[styles.groupSection, { borderColor: palette.border.subtle }]}
            >
              <View
                ref={(ref) => {
                  errorHeaderRefs.current[group.id] = ref;
                }}
                style={[
                  styles.groupHeader,
                  isMissing
                    ? { backgroundColor: palette.status.errorBg, borderRadius: RADII.sm, padding: SPACING[2] }
                    : null,
                ]}
              >
                <View style={styles.groupHeaderText}>
                  <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
                    {group.title}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: isMissing ? palette.status.errorText : palette.text.secondary },
                    ]}
                  >
                    {isMissing
                      ? `Please choose ${group.minSelect} option to continue`
                      : isRequired
                        ? `Required • Pick ${group.minSelect}${group.maxSelect > group.minSelect ? `–${group.maxSelect}` : ''}`
                        : `Optional • Up to ${group.maxSelect}`}
                  </Text>
                </View>
                {isRequired ? (
                  <View
                    style={[
                      styles.reqBadge,
                      {
                        backgroundColor: isMissing
                          ? palette.status.errorText
                          : palette.bg.surfaceSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        { color: isMissing ? '#FFFFFF' : palette.text.secondary },
                      ]}
                    >
                      REQUIRED
                    </Text>
                  </View>
                ) : null}
              </View>

              <View
                accessibilityRole={group.selectionType === 'SINGLE' ? 'radiogroup' : undefined}
                style={styles.optionsList}
              >
                {group.options.map((option) => {
                  const isSelected = selectedIds.includes(option.id);
                  const isOptionDisabled = !option.isAvailable;

                  return (
                    <Pressable
                      key={option.id}
                      disabled={isOptionDisabled}
                      accessibilityRole={group.selectionType === 'SINGLE' ? 'radio' : 'checkbox'}
                      accessibilityState={{
                        checked: isSelected,
                        disabled: isOptionDisabled,
                      }}
                      accessibilityLabel={`${option.name}, ${
                        option.priceDeltaPaise === 0
                          ? 'included'
                          : `${Math.round(option.priceDeltaPaise / 100)} rupees`
                      }${isOptionDisabled ? '. Currently unavailable.' : ''}`}
                      onPress={() => handleToggleOption(group, option)}
                      style={[
                        styles.optionRow,
                        { borderBottomColor: palette.border.subtle },
                        isOptionDisabled && styles.optionDisabled,
                      ]}
                    >
                      <View style={styles.optionLeft}>
                        <FssaiMark mark={option.fssaiMark} size={12} />
                        <Text
                          style={[
                            TYPOGRAPHY.bodyLg,
                            {
                              color: isOptionDisabled
                                ? palette.text.disabled
                                : palette.text.primary,
                              flex: 1,
                            },
                          ]}
                        >
                          {option.name}
                        </Text>
                        {isOptionDisabled ? (
                          <View
                            style={[
                              styles.unavailPill,
                              { backgroundColor: palette.bg.surfaceSubtle },
                            ]}
                          >
                            <Text style={[TYPOGRAPHY.micro, { color: palette.text.disabled }]}>
                              Unavailable
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.optionRight}>
                        <Text
                          style={[
                            TYPOGRAPHY.bodySm,
                            {
                              color: isOptionDisabled
                                ? palette.text.disabled
                                : palette.text.secondary,
                              fontVariant: ['tabular-nums'],
                            },
                          ]}
                        >
                          {option.priceDeltaPaise === 0
                            ? 'Included'
                            : `+${formatInrPaise(option.priceDeltaPaise)}`}
                        </Text>

                        {group.selectionType === 'SINGLE' ? (
                          <View
                            style={[
                              styles.radioOuter,
                              {
                                borderColor: isSelected ? ctaBg : palette.border.control,
                              },
                            ]}
                          >
                            {isSelected ? (
                              <View style={[styles.radioInner, { backgroundColor: ctaBg }]} />
                            ) : null}
                          </View>
                        ) : (
                          <View
                            style={[
                              styles.checkbox,
                              {
                                borderColor: isSelected ? ctaBg : palette.border.control,
                                backgroundColor: isSelected ? ctaBg : 'transparent',
                              },
                            ]}
                          >
                            {isSelected ? (
                              <Ionicons name="checkmark" size={14} color={ctaText} />
                            ) : null}
                          </View>
                        )}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}

        <View style={styles.noteSection}>
          <View style={styles.noteLabelRow}>
            <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
              Cooking Note (Optional)
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: palette.text.tertiary }]}>
              {cookingNote.length}/80
            </Text>
          </View>
          <TextInput
            value={cookingNote}
            onChangeText={(txt) => setCookingNote(txt.slice(0, 80))}
            placeholder="Less oil, extra mint leaves, no cutlery..."
            placeholderTextColor={palette.text.tertiary}
            accessibilityLabel="Cooking note"
            style={[
              styles.noteInput,
              {
                color: palette.text.primary,
                backgroundColor: palette.bg.surfaceSubtle,
                borderColor: palette.border.control,
              },
            ]}
          />
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: palette.bg.surface,
            borderTopColor: palette.border.subtle,
          },
        ]}
      >
        <View style={[styles.qtyBox, { borderColor: palette.border.control }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease quantity"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              setQuantity((q) => Math.max(1, q - 1));
            }}
            style={styles.qtyBtn}
          >
            <Ionicons name="remove" size={18} color={palette.text.primary} />
          </Pressable>
          <Text
            accessibilityLabel={`Quantity ${quantity}`}
            style={[TYPOGRAPHY.bodyLg, styles.qtyValue, { color: palette.text.primary }]}
          >
            {quantity}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase quantity"
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              setQuantity((q) => Math.min(25, q + 1));
            }}
            style={styles.qtyBtn}
          >
            <Ionicons name="add" size={18} color={palette.text.primary} />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add to Cart, total ${formatInrPaise(totalPaise)}`}
          onPress={handleConfirm}
          style={({ pressed }) => [
            styles.submitBtn,
            { backgroundColor: ctaBg, opacity: pressed ? 0.92 : 1 },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.bodyLg,
              { color: ctaText, fontWeight: '800', fontVariant: ['tabular-nums'] },
            ]}
          >
            Add to Cart • {formatInrPaise(totalPaise)}
          </Text>
        </Pressable>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: SPACING[4],
    paddingBottom: SPACING[3],
    borderBottomWidth: 1,
    gap: SPACING[2],
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  headerTitle: {
    flex: 1,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  allergenRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  scrollContent: {
    padding: SPACING[4],
    gap: SPACING[4],
  },
  comboCard: {
    borderRadius: RADII.md,
    padding: SPACING[3],
    gap: SPACING[2],
  },
  comboUnavailableCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: SPACING[3],
  },
  comboTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  comboBadgeRow: {
    flex: 1,
    gap: 2,
  },
  comboToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING[3],
    minHeight: 36,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  groupSection: {
    gap: SPACING[2],
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  groupHeaderText: {
    flex: 1,
    gap: 2,
  },
  reqBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.xs,
  },
  optionsList: {
    gap: 2,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingVertical: SPACING[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: SPACING[3],
  },
  optionDisabled: {
    opacity: 0.65,
  },
  optionLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  unavailPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  optionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteSection: {
    gap: SPACING[2],
  },
  noteLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  noteInput: {
    minHeight: 48,
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING[3],
    fontSize: 14,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    paddingHorizontal: SPACING[4],
    paddingTop: SPACING[3],
    borderTopWidth: 1,
  },
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.md,
    height: 52,
    paddingHorizontal: SPACING[2],
  },
  qtyBtn: {
    width: 34,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyValue: {
    minWidth: 24,
    textAlign: 'center',
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  submitBtn: {
    flex: 1,
    height: 52,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[4],
  },
});
