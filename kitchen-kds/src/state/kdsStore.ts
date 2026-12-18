import type {
  BomIngredient,
  KdsAnalyticsSummary,
  KdsAuditLog,
  KdsPrintJob,
  KdsPrinterConfig,
  KdsRackSlot,
  KdsStationTicketDTO,
  KitchenPauseState,
  MenuItem,
  PrepStation,
} from '@kitchenroof/shared-contracts';
import { create } from 'zustand';
import { KDS_ENV } from '../config/env';
import { kdsLocalRepo, type LocalPrintJobRecord } from '../db/repository';
import { kdsJsonKv } from '../storage/mmkv';

const THEME_PREF_KEY = 'kds.ui.themeMode.v1';
const SIM_PRINTER_PREF_KEY = 'kds.printer.preferSimulator.v1';

export interface RecallBannerInfo {
  orderId: string;
  orderNumber: string;
  targetStatusLabel: string;
  expiresAtMs: number;
}

interface KdsStoreState {
  kitchenId: string;
  themeMode: 'dark' | 'light';
  activeStation: PrepStation | 'ALL';
  sidebarOpen: boolean;
  batchBannerExpanded: boolean;
  wsConnected: boolean;
  isOffline: boolean;
  lastSequence: number;
  nowMs: number;
  keepScreenOn: boolean;
  preferSimulatorPrinter: boolean;
  kioskActive: boolean;
  kioskIsDeviceOwner: boolean;
  voiceListening: boolean;
  lastVoiceTranscript: string | null;
  tickets: KdsStationTicketDTO[];
  menuItems: MenuItem[];
  bomIngredients: BomIngredient[];
  rackSlots: KdsRackSlot[];
  printers: KdsPrinterConfig[];
  remotePrintJobs: KdsPrintJob[];
  localPrintJobs: LocalPrintJobRecord[];
  pauseState: KitchenPauseState;
  analytics: KdsAnalyticsSummary | null;
  auditLogs: KdsAuditLog[];
  recallHistory: Array<{ orderId: string; orderNumber: string; reason: string; recalledAt: string }>;
  pendingMutationCount: number;
  undoBanner: RecallBannerInfo | null;
  selectedExpoOrderId: string | null;
  pinModalOpen: boolean;
  manualPosOpen: boolean;
  printerAlertOpen: boolean;
  recallHistoryOpen: boolean;

  hydrateFromLocal: () => void;
  setThemeMode: (mode: 'dark' | 'light') => void;
  setActiveStation: (station: PrepStation | 'ALL') => void;
  setSidebarOpen: (open: boolean) => void;
  setBatchBannerExpanded: (expanded: boolean) => void;
  setConnectionState: (params: { wsConnected: boolean; isOffline: boolean }) => void;
  tickClock: () => void;
  setKeepScreenOnState: (val: boolean) => void;
  setPreferSimulatorPrinter: (val: boolean) => void;
  setKioskState: (active: boolean, isDeviceOwner: boolean) => void;
  setVoiceState: (listening: boolean, transcript?: string | null) => void;
  setTickets: (tickets: KdsStationTicketDTO[]) => void;
  upsertTicket: (ticket: KdsStationTicketDTO) => void;
  removeTicket: (orderId: string) => void;
  setMenuItems: (items: MenuItem[]) => void;
  applyAuto86ToMenuItems: (menuItemIds: string[], isAvailable: boolean, reason: string | null) => void;
  setBomIngredients: (items: BomIngredient[]) => void;
  upsertBomIngredient: (partial: {
    ingredientId: string;
    newStockMilli: number;
    auto86Triggered: boolean;
    updatedAt: string;
  }) => void;
  setRackSlots: (slots: KdsRackSlot[]) => void;
  setPrintersAndJobs: (printers: KdsPrinterConfig[], remoteJobs: KdsPrintJob[]) => void;
  refreshLocalQueues: () => void;
  setPauseState: (state: KitchenPauseState) => void;
  setAnalytics: (summary: KdsAnalyticsSummary) => void;
  setAuditLogs: (logs: KdsAuditLog[]) => void;
  appendRecallHistory: (entry: { orderId: string; orderNumber: string; reason: string; recalledAt: string }) => void;
  setLastSequence: (seq: number) => void;
  showUndoBanner: (banner: RecallBannerInfo) => void;
  clearUndoBanner: () => void;
  openExpoModal: (orderId: string | null) => void;
  setPinModalOpen: (open: boolean) => void;
  setManualPosOpen: (open: boolean) => void;
  setPrinterAlertOpen: (open: boolean) => void;
  setRecallHistoryOpen: (open: boolean) => void;
}

export const useKdsStore = create<KdsStoreState>((set, get) => ({
  kitchenId: KDS_ENV.kitchenId,
  themeMode: 'dark',
  activeStation: 'ALL',
  sidebarOpen: true,
  batchBannerExpanded: true,
  wsConnected: false,
  isOffline: false,
  lastSequence: 0,
  nowMs: Date.now(),
  keepScreenOn: true,
  preferSimulatorPrinter: false,
  kioskActive: false,
  kioskIsDeviceOwner: false,
  voiceListening: false,
  lastVoiceTranscript: null,
  tickets: [],
  menuItems: [],
  bomIngredients: [],
  rackSlots: [],
  printers: [],
  remotePrintJobs: [],
  localPrintJobs: [],
  pauseState: {
    kitchenId: KDS_ENV.kitchenId,
    isPaused: false,
    pausedAt: null,
    resumeAt: null,
    reason: null,
    pausedByStaffId: null,
    isAutoSurgeActive: false,
    activeSurgeExtraMinutes: 0,
    surgePausedItemIds: [],
  },
  analytics: null,
  auditLogs: [],
  recallHistory: [],
  pendingMutationCount: 0,
  undoBanner: null,
  selectedExpoOrderId: null,
  pinModalOpen: false,
  manualPosOpen: false,
  printerAlertOpen: false,
  recallHistoryOpen: false,

  hydrateFromLocal: () => {
    const savedTheme = kdsJsonKv.get<'dark' | 'light'>(THEME_PREF_KEY);
    const savedSimPrinter = kdsJsonKv.get<boolean>(SIM_PRINTER_PREF_KEY);
    const kitchenId = get().kitchenId;
    const tickets = kdsLocalRepo.getTickets(kitchenId);
    const bomIngredients = kdsLocalRepo.getBomIngredients(kitchenId);
    const rackSlots = kdsLocalRepo.getRackSlots(kitchenId);
    const lastSequence = kdsLocalRepo.getLastSequence(kitchenId);
    const pendingMutationCount = kdsLocalRepo.listPendingMutations().length;
    const localPrintJobs = kdsLocalRepo.listPrintJobs();
    set({
      themeMode: savedTheme === 'light' ? 'light' : 'dark',
      preferSimulatorPrinter: savedSimPrinter === true,
      tickets,
      bomIngredients,
      rackSlots,
      lastSequence,
      pendingMutationCount,
      localPrintJobs,
    });
  },

  setThemeMode: (mode) => {
    kdsJsonKv.set(THEME_PREF_KEY, mode);
    set({ themeMode: mode });
  },

  setActiveStation: (activeStation) => set({ activeStation }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setBatchBannerExpanded: (batchBannerExpanded) => set({ batchBannerExpanded }),
  setConnectionState: ({ wsConnected, isOffline }) => set({ wsConnected, isOffline }),

  tickClock: () => {
    const now = Date.now();
    const banner = get().undoBanner;
    set({
      nowMs: now,
      undoBanner: banner && banner.expiresAtMs <= now ? null : banner,
    });
  },

  setKeepScreenOnState: (keepScreenOn) => set({ keepScreenOn }),
  setPreferSimulatorPrinter: (preferSimulatorPrinter) => {
    kdsJsonKv.set(SIM_PRINTER_PREF_KEY, preferSimulatorPrinter);
    set({ preferSimulatorPrinter });
  },
  setKioskState: (kioskActive, kioskIsDeviceOwner) => set({ kioskActive, kioskIsDeviceOwner }),
  setVoiceState: (voiceListening, transcript) =>
    set((s) => ({
      voiceListening,
      lastVoiceTranscript: transcript !== undefined ? transcript : s.lastVoiceTranscript,
    })),

  setTickets: (tickets) => {
    kdsLocalRepo.upsertTickets(tickets, true);
    set({ tickets: kdsLocalRepo.getTickets(get().kitchenId) });
  },

  upsertTicket: (ticket) => {
    if (ticket.status === 'DELIVERED' || ticket.status === 'CANCELLED' || ticket.status === 'REFUNDED') {
      kdsLocalRepo.removeDeliveredOrCancelledTickets(ticket.orderId);
      set((s) => ({ tickets: s.tickets.filter((t) => t.orderId !== ticket.orderId) }));
      return;
    }
    kdsLocalRepo.upsertTickets([ticket], false);
    set((s) => {
      const idx = s.tickets.findIndex((t) => t.orderId === ticket.orderId);
      if (idx === -1) {
        return { tickets: [...s.tickets, ticket] };
      }
      const next = [...s.tickets];
      next[idx] = ticket;
      return { tickets: next };
    });
  },

  removeTicket: (orderId) => {
    kdsLocalRepo.removeDeliveredOrCancelledTickets(orderId);
    set((s) => ({ tickets: s.tickets.filter((t) => t.orderId !== orderId) }));
  },

  setMenuItems: (menuItems) => set({ menuItems }),

  applyAuto86ToMenuItems: (menuItemIds, isAvailable, reason) => {
    if (menuItemIds.length === 0) return;
    const setIds = new Set(menuItemIds);
    set((s) => ({
      menuItems: s.menuItems.map((m) =>
        setIds.has(m.id) ? { ...m, isAvailable, auto86Reason: reason } : m,
      ),
    }));
  },

  setBomIngredients: (bomIngredients) => {
    kdsLocalRepo.upsertBomIngredients(bomIngredients);
    set({ bomIngredients });
  },

  upsertBomIngredient: (partial) => {
    set((s) => {
      const next = s.bomIngredients.map((i) =>
        i.id === partial.ingredientId
          ? {
              ...i,
              currentStockMilli: partial.newStockMilli,
              isAuto86Triggered: partial.auto86Triggered,
              updatedAt: partial.updatedAt,
            }
          : i,
      );
      kdsLocalRepo.upsertBomIngredients(next);
      return { bomIngredients: next };
    });
  },

  setRackSlots: (rackSlots) => {
    kdsLocalRepo.upsertRackSlots(rackSlots);
    set({ rackSlots });
  },

  setPrintersAndJobs: (printers, remotePrintJobs) => set({ printers, remotePrintJobs }),

  refreshLocalQueues: () =>
    set({
      pendingMutationCount: kdsLocalRepo.listPendingMutations().length,
      localPrintJobs: kdsLocalRepo.listPrintJobs(),
    }),

  setPauseState: (pauseState) => set({ pauseState }),
  setAnalytics: (analytics) => set({ analytics }),
  setAuditLogs: (auditLogs) => set({ auditLogs }),
  appendRecallHistory: (entry) =>
    set((s) => ({
      recallHistory: [entry, ...s.recallHistory.filter((r) => r.orderId !== entry.orderId)].slice(0, 30),
    })),

  setLastSequence: (seq) => {
    kdsLocalRepo.setLastSequence(get().kitchenId, seq);
    set({ lastSequence: seq });
  },

  showUndoBanner: (undoBanner) => set({ undoBanner }),
  clearUndoBanner: () => set({ undoBanner: null }),
  openExpoModal: (selectedExpoOrderId) => set({ selectedExpoOrderId }),
  setPinModalOpen: (pinModalOpen) => set({ pinModalOpen }),
  setManualPosOpen: (manualPosOpen) => set({ manualPosOpen }),
  setPrinterAlertOpen: (printerAlertOpen) => set({ printerAlertOpen }),
  setRecallHistoryOpen: (recallHistoryOpen) => set({ recallHistoryOpen }),
}));
