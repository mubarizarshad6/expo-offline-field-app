import Purchases, { type CustomerInfo } from 'react-native-purchases';

import { BillingCancelled, type Billing, type Plan } from './types';

/**
 * Store subscriptions through RevenueCat (StoreKit 2 on iOS, Play Billing on Android).
 *
 * The app user id is the Supabase user id, so the revenuecat-webhook Edge Function
 * can update public.entitlements. The app reads the plan for UI only; the server
 * enforces limits from its own copy, so a tampered client gains nothing.
 */
export function createRevenueCatBilling(apiKey: string, userId: string, entitlement: string): Billing {
  Purchases.configure({ apiKey, appUserID: userId });
  const planOf = (info: CustomerInfo): Plan => (info.entitlements.active[entitlement] ? 'pro' : 'free');

  const currentPackage = async () => {
    const offerings = await Purchases.getOfferings();
    return offerings.current?.monthly ?? offerings.current?.availablePackages[0] ?? null;
  };

  return {
    provider: 'revenuecat',
    canPurchase: true,
    getPlan: async () => planOf(await Purchases.getCustomerInfo()),
    async getOffer() {
      const pkg = await currentPackage();
      if (!pkg) return null;
      const intro = pkg.product.introPrice;
      return {
        priceLabel: pkg.product.priceString + (pkg.packageType === 'MONTHLY' ? ' / month' : ''),
        trialLabel: intro && intro.price === 0 ? `${intro.periodNumberOfUnits}-${intro.periodUnit.toLowerCase()} free trial` : null,
      };
    },
    async purchase() {
      const pkg = await currentPackage();
      if (!pkg) throw new Error('No subscription is available right now');
      try {
        const { customerInfo } = await Purchases.purchasePackage(pkg);
        return planOf(customerInfo);
      } catch (error) {
        if ((error as { userCancelled?: boolean }).userCancelled) throw new BillingCancelled();
        throw error;
      }
    },
    restore: async () => planOf(await Purchases.restorePurchases()),
    onChange(listener) {
      const handler = (info: CustomerInfo) => listener(planOf(info));
      Purchases.addCustomerInfoUpdateListener(handler);
      return () => Purchases.removeCustomerInfoUpdateListener(handler);
    },
  };
}
