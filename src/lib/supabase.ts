import 'react-native-url-polyfill/auto';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Storage from 'expo-sqlite/kv-store';
import { AppState, Platform } from 'react-native';

import { config } from './config';

let client: SupabaseClient | null = null;

/** The Supabase client, created on first use. Only called in Supabase mode. */
export function supabase(): SupabaseClient {
  if (client) return client;
  client = createClient(config.supabaseUrl, config.supabaseKey, {
    auth: {
      // Sessions persist in SQLite's key-value store on device, localStorage on web.
      storage: Platform.OS === 'web' ? undefined : Storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  if (Platform.OS !== 'web') {
    // Refresh tokens only while the app is in the foreground.
    AppState.addEventListener('change', (state) => {
      if (state === 'active') client?.auth.startAutoRefresh();
      else client?.auth.stopAutoRefresh();
    });
  }
  return client;
}
