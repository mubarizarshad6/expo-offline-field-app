import type { SupabaseClient } from '@supabase/supabase-js';

import type { Billing, Plan } from './types';

/**
 * Read-only plan from public.entitlements (kept current by the RevenueCat
 * webhook). Used where store purchases are not available, such as the web build.
 */
export function createServerBilling(client: SupabaseClient): Billing {
  const getPlan = async (): Promise<Plan> => {
    const { data } = await client.rpc('is_pro');
    return data === true ? 'pro' : 'free';
  };
  return {
    provider: 'server',
    canPurchase: false,
    getPlan,
    getOffer: async () => null,
    purchase: () => Promise.reject(new Error('Subscribe from the iOS or Android app')),
    restore: getPlan,
    onChange: () => () => undefined,
  };
}
