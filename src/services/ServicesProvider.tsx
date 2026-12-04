import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { openExpoDriver } from '@/data/db/expoDriver';
import { useAppStore } from '@/state/appStore';

import { createServices, type AppServices, type SessionUser } from './createServices';

const ServicesContext = createContext<AppServices | null>(null);

/**
 * Creates the services for the signed-in user and wires the triggers that
 * start a sync: connection restored, app back in the foreground, demo "offline"
 * switch turned off. Each user gets their own database file, so switching
 * accounts on a shared phone never mixes jobs.
 */
export function ServicesProvider({ user, children, fallback }: { user: SessionUser; children: ReactNode; fallback: ReactNode }) {
  const queryClient = useQueryClient();
  const [services, setServices] = useState<AppServices | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let disposed = false;
    let created: AppServices | null = null;
    (async () => {
      const driver = await openExpoDriver(`groundwork-${user.id}.db`);
      created = await createServices({ driver, user, onDataChanged: () => void queryClient.invalidateQueries() });
      if (disposed) await created.dispose();
      else setServices(created);
    })().catch((e: Error) => setError(e));
    return () => {
      disposed = true;
      void created?.dispose();
    };
  }, [user, queryClient]);

  useEffect(() => {
    if (!services) return;
    let wasOnline = useAppStore.getState().deviceOnline;
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      useAppStore.getState().setDeviceOnline(online);
      if (online && !wasOnline) void services.engine.sync();
      wasOnline = online;
    });
    const unsubscribeSim = useAppStore.subscribe((state, previous) => {
      if (previous.simulatedOffline && !state.simulatedOffline) void services.engine.syncNow();
      if (!previous.simulatedOffline && state.simulatedOffline) void services.engine.sync({ pull: false });
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void services.engine.sync();
    });
    return () => {
      unsubscribeNet();
      unsubscribeSim();
      appState.remove();
    };
  }, [services]);

  if (error) throw error;
  if (!services) return <>{fallback}</>;
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const value = useContext(ServicesContext);
  if (!value) throw new Error('useServices must be used inside ServicesProvider');
  return value;
}
