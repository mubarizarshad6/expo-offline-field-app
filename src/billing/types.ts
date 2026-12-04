export type Plan = 'free' | 'pro';

export interface Offer {
  priceLabel: string;
  trialLabel: string | null;
}

export interface Billing {
  /** Human-readable source, shown in Settings. */
  readonly provider: 'demo' | 'revenuecat' | 'server';
  readonly canPurchase: boolean;
  getPlan(): Promise<Plan>;
  getOffer(): Promise<Offer | null>;
  /** Resolves with the new plan. Throws BillingCancelled if the user backs out. */
  purchase(): Promise<Plan>;
  restore(): Promise<Plan>;
  onChange(listener: (plan: Plan) => void): () => void;
}

export class BillingCancelled extends Error {
  constructor() {
    super('Purchase cancelled');
    this.name = 'BillingCancelled';
  }
}
