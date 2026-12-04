import { create } from 'zustand';

import type { Plan } from '@/billing/types';
import type { SyncSnapshot } from '@/sync/syncEngine';

interface AppState {
  /** What the OS reports. */
  deviceOnline: boolean;
  /** Demo control: pretend there is no signal, without touching the phone's settings. */
  simulatedOffline: boolean;
  sync: SyncSnapshot;
  plan: Plan;
  setDeviceOnline(online: boolean): void;
  setSimulatedOffline(offline: boolean): void;
  setSync(snapshot: SyncSnapshot): void;
  setPlan(plan: Plan): void;
}

export const useAppStore = create<AppState>((set) => ({
  deviceOnline: true,
  simulatedOffline: false,
  sync: { phase: 'idle', pending: 0, inFlight: 0, failed: 0, conflicts: 0, nextAttemptAt: null, lastSyncedAt: null, lastError: null },
  plan: 'free',
  setDeviceOnline: (deviceOnline) => set({ deviceOnline }),
  setSimulatedOffline: (simulatedOffline) => set({ simulatedOffline }),
  setSync: (sync) => set({ sync }),
  setPlan: (plan) => set({ plan }),
}));

export const isOnline = () => {
  const { deviceOnline, simulatedOffline } = useAppStore.getState();
  return deviceOnline && !simulatedOffline;
};

export const useIsOnline = () => useAppStore((s) => s.deviceOnline && !s.simulatedOffline);
