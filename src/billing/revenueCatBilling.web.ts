import type { Billing } from './types';

/** Store purchases do not exist on web. The services layer uses server billing there. */
export function createRevenueCatBilling(): Billing | null {
  return null;
}
