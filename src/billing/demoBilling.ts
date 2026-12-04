import type { Billing, Plan } from './types';

/**
 * Demo mode: a local switch that behaves like a store purchase, so the whole
 * Pro flow can be tried without App Store or Play accounts. Nothing is charged.
 */
export interface DemoBilling extends Billing {
  /** Back to Free, so the demo can show the upgrade flow again. */
  reset(): Promise<Plan>;
}

export function createDemoBilling(storage: { get(): Promise<string | null>; set(value: string): Promise<void> }): DemoBilling {
  const listeners = new Set<(plan: Plan) => void>();
  const set = async (plan: Plan) => {
    await storage.set(plan);
    listeners.forEach((l) => l(plan));
    return plan;
  };
  return {
    provider: 'demo',
    canPurchase: true,
    getPlan: async () => ((await storage.get()) === 'pro' ? 'pro' : 'free'),
    getOffer: async () => ({ priceLabel: '$9.99 / month', trialLabel: '7-day free trial' }),
    purchase: async () => {
      await new Promise((r) => setTimeout(r, 600));
      return set('pro');
    },
    restore: async () => ((await storage.get()) === 'pro' ? 'pro' : 'free'),
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reset: () => set('free'),
  };
}
