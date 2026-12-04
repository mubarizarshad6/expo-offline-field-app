import { Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

/**
 * Public, client-safe configuration only. Model keys and the service role key
 * live in Edge Function secrets and never ship in the app bundle.
 */
export const config = {
  /** Without a Supabase project the app runs against the in-memory demo server. */
  mode: supabaseUrl && supabaseKey ? ('supabase' as const) : ('demo' as const),
  supabaseUrl,
  supabaseKey,
  revenueCatKey: Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
    default: undefined,
  }),
  revenueCatEntitlement: process.env.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT ?? 'pro',
};
