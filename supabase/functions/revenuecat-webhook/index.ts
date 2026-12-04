import { createClient } from 'npm:@supabase/supabase-js@2';

import { createHandler } from './handler.ts';

const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

Deno.serve(
  createHandler({
    secret: Deno.env.get('REVENUECAT_WEBHOOK_SECRET') ?? '',
    entitlementId: Deno.env.get('REVENUECAT_ENTITLEMENT_ID') ?? 'pro',
    async apply(change) {
      const { data, error } = await service.rpc('apply_entitlement_event', {
        p_user: change.userId,
        p_plan: change.plan,
        p_expires_at: change.expiresAt,
        p_event_at: change.eventAt,
      });
      // Throwing returns a 500, and RevenueCat retries the delivery later.
      if (error) throw error;
      return data === true;
    },
  }),
);
