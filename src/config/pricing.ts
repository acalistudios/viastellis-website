/**
 * Display catalog and stable Stripe lookup keys (not browser-controlled prices).
 *
 * The backend resolves each key in its own Stripe environment and verifies the
 * app tag, amount, currency, interval and credit grant against its allowlist.
 * No build-time Stripe Price secrets are needed.
 *
 * Credits per purchase are defined on each Stripe Price's metadata.credits and
 * granted server-side by stripe-webhook — they are intentionally NOT trusted
 * from this client file.
 */

export interface PlanOption {
  id: string
  label: string
  /** Human-readable price, display only. */
  priceLabel: string
  /** Sub-label, e.g. credits/month. */
  detail: string
  credits: number
  mode: 'subscription' | 'payment'
  priceId: string
  /** Google Play product or subscription ID; independent of Stripe catalog. */
  playProductId?: string
  /** App Store product ID. Apple forbids ':' so subscriptions differ from Play;
   *  omitted = same as playProductId. revenuecat-webhook maps both. */
  appStoreProductId?: string
  highlight?: boolean
  badge?: string
}

export const SUBSCRIPTIONS: PlanOption[] = [
  {
    id: 'monthly',
    label: 'Monthly',
    priceLabel: '$4.99 / mo',
    detail: 'All Stella AI readings included · 7-day free trial',
    credits: 30,
    mode: 'subscription',
    priceId: 'vs_sub_monthly',
    playProductId: 'viastellis_premium:monthly',
    appStoreProductId: 'viastellis_premium_monthly',
    highlight: true,
    badge: 'Most popular',
  },
  {
    id: 'annual',
    label: 'Annual',
    priceLabel: '$39.99 / yr',
    detail: 'All Stella AI readings included · save $19.89 vs monthly',
    credits: 360,
    mode: 'subscription',
    priceId: 'vs_sub_annual_3999',
    playProductId: 'viastellis_premium:annual',
    appStoreProductId: 'viastellis_premium_annual',
    badge: 'Best value',
  },
]

export const CREDIT_PACKS: PlanOption[] = [
  {
    id: 'taster',
    label: 'Taster',
    priceLabel: '$0.99',
    detail: '10 credits',
    credits: 10,
    mode: 'payment',
    priceId: 'vs_pack_taster',
    playProductId: 'credits_taster',
  },
  {
    id: 'standard',
    label: 'Standard',
    priceLabel: '$2.99',
    detail: '35 credits',
    credits: 35,
    mode: 'payment',
    priceId: 'vs_pack_standard',
    playProductId: 'credits_standard',
  },
  {
    id: 'value',
    label: 'Value',
    priceLabel: '$5.99',
    detail: '80 credits',
    credits: 80,
    mode: 'payment',
    priceId: 'vs_pack_value',
    playProductId: 'credits_value',
    highlight: true,
  },
  {
    id: 'bulk',
    label: 'Bulk',
    priceLabel: '$12.99',
    detail: '200 credits',
    credits: 200,
    mode: 'payment',
    priceId: 'vs_pack_bulk',
    playProductId: 'credits_bulk',
  },
]
