import { deepStrictEqual as assertEquals } from 'node:assert/strict';

import { createHandler, toChange, type EntitlementChange } from './handler.ts';

const USER = '5b0e8a52-0000-4000-8000-000000000001';

function setup() {
  const applied: EntitlementChange[] = [];
  const handler = createHandler({
    secret: 's3cret',
    entitlementId: 'pro',
    apply: (c) => {
      applied.push(c);
      return Promise.resolve(true);
    },
  });
  const send = (event: unknown, auth = 'Bearer s3cret') =>
    handler(new Request('http://local', { method: 'POST', headers: { authorization: auth }, body: JSON.stringify({ event }) }));
  return { applied, send };
}

const event = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  app_user_id: USER,
  entitlement_ids: ['pro'],
  event_timestamp_ms: Date.parse('2026-12-04T10:00:00Z'),
  expiration_at_ms: Date.parse('2027-01-04T10:00:00Z'),
  ...extra,
});

Deno.test('rejects requests without the shared secret', async () => {
  const { send, applied } = setup();
  assertEquals((await send(event('INITIAL_PURCHASE'), 'Bearer wrong')).status, 401);
  assertEquals((await send(event('INITIAL_PURCHASE'), '')).status, 401);
  assertEquals(applied.length, 0);
});

Deno.test('a purchase grants Pro until the expiration date', async () => {
  const { send, applied } = setup();
  assertEquals((await send(event('INITIAL_PURCHASE'))).status, 200);
  assertEquals(applied[0], { userId: USER, plan: 'pro', expiresAt: '2027-01-04T10:00:00.000Z', eventAt: '2026-12-04T10:00:00.000Z' });
});

Deno.test('cancelling keeps access until expiry; expiration removes it', () => {
  assertEquals(toChange(event('CANCELLATION'), 'pro')?.plan, 'pro');
  assertEquals(toChange(event('EXPIRATION'), 'pro'), { userId: USER, plan: 'free', expiresAt: null, eventAt: '2026-12-04T10:00:00.000Z' });
});

Deno.test('ignores other entitlements, unknown types and non-UUID users, but acknowledges them', async () => {
  const { send, applied } = setup();
  for (const e of [
    event('RENEWAL', { entitlement_ids: ['team'] }),
    event('TEST'),
    event('RENEWAL', { app_user_id: '$RCAnonymousID:abc' }),
  ]) {
    const res = await send(e);
    assertEquals(res.status, 200);
    assertEquals((await res.json()).ignored, true);
  }
  assertEquals(applied.length, 0);
});
