import { Capacitor } from '@capacitor/core'
import type { PurchasesPackage } from '@revenuecat/purchases-capacitor'
import type { PlanOption } from '../config/pricing'

/** The store product ID for this plan on the current platform. */
export function storeProductId(plan: PlanOption): string | undefined {
  if (Capacitor.getPlatform() === 'ios') return plan.appStoreProductId ?? plan.playProductId
  return plan.playProductId
}

/** True when a stored subscription_price_id is this plan's Play or App Store ID. */
export function isStoreProductOf(plan: PlanOption, id: string | null | undefined): boolean {
  return !!id && (id === plan.playProductId || id === plan.appStoreProductId)
}

export function findPurchasePackage(packages: PurchasesPackage[], plan: PlanOption) {
  const want = storeProductId(plan)
  const matches = packages.filter(pkg => pkg.product.identifier === want)
  // Ambiguous offerings need configuration repair, never a guessed product.
  return matches.length === 1 ? matches[0] : undefined
}
