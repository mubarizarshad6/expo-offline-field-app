import { error, json, safeEqual } from '../_shared/http.ts';

/**
 * RevenueCat webhook: keeps public.entitlements in step with the stores, so the
 * server (not the app) decides who is Pro. The app logs in to RevenueCat with
 * the Supabase user id, which arrives here as app_user_id.
 */

export interface EntitlementChange {
  userId: string;
  plan: 'free' | 'pro';
  expiresAt: string | null;
  eventAt: string;
}

export interface WebhookDeps {
  secret: string;
  entitlementId: string;
  /** Returns false when a newer event was already applied. */
  apply(change: EntitlementChange): Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Events that grant or keep access until expiration_at_ms. CANCELLATION only
// turns off auto-renew; access continues until the period ends.
const ACTIVE = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'NON_RENEWING_PURCHASE',
  'CANCELLATION',
  'BILLING_ISSUE',
  'SUBSCRIPTION_EXTENDED',
  'TEMPORARY_ENTITLEMENT_GRANT',
]);
const ENDED = new Set(['EXPIRATION', 'REFUND_REVERSED_ACCESS']);

interface RcEvent {
  type?: string;
  app_user_id?: string;
  entitlement_ids?: string[] | null;
  expiration_at_ms?: number | null;
  event_timestamp_ms?: number;
}

export function toChange(event: RcEvent, entitlementId: string): EntitlementChange | null {
  if (!event.type || !event.app_user_id || !UUID.test(event.app_user_id) || !event.event_timestamp_ms) return null;
  if (event.entitlement_ids && !event.entitlement_ids.includes(entitlementId)) return null;
  const eventAt = new Date(event.event_timestamp_ms).toISOString();
  const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms).toISOString() : null;
  if (ACTIVE.has(event.type)) return { userId: event.app_user_id, plan: 'pro', expiresAt, eventAt };
  if (ENDED.has(event.type)) return { userId: event.app_user_id, plan: 'free', expiresAt: null, eventAt };
  return null;
}

export function createHandler(deps: WebhookDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return error(405, 'method_not_allowed', 'Use POST');
    const auth = req.headers.get('authorization') ?? '';
    if (!deps.secret || !safeEqual(auth, `Bearer ${deps.secret}`)) return error(401, 'unauthorized', 'Bad signature');

    let body: { event?: RcEvent };
    try {
      body = await req.json();
    } catch {
      return error(400, 'bad_request', 'Body must be JSON');
    }

    const change = body.event ? toChange(body.event, deps.entitlementId) : null;
    // Unknown or irrelevant events are acknowledged so RevenueCat stops retrying them.
    if (!change) return json({ ok: true, ignored: true });

    const applied = await deps.apply(change);
    return json({ ok: true, applied });
  };
}
