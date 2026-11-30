import type { UsageCounters } from './usageTypes'

// What each metered service costs, for the estimates on /admin/system/costs
// (lib/usage/usageReport.ts). Constants, not env vars, so DEV and PROD
// always price alike. Google bills in USD and is converted at the live USD/ILS rate (USD_TO_ILS is the fallback);
// the 019 OTP rates are flat shekel constants with no monthly free allowance (the only free units are the 5 bonus SMS credits 019 granted
// once, which usageReport.ts takes off the first SMS sends of the account's lifetime):
// 0.02 ₪ per SMS (Israeli numbers) and 0.075 ₪ per WhatsApp message (other
// countries), as contracted with 019 (verified 2026-11). What 019 packages
// were bought is tracked apart, as a lifetime quota (lib/usage/quota.ts). These are estimates from
// our own counters, not an invoice: re-check the price pages below when
// `verifiedAt` gets old.

export type Currency = 'USD' | 'ILS'

export interface Money {
  amount: number
  currency: Currency
}

/** A price band: units up to `upTo` (the month's running total) cost `unitPrice` each. */
export interface PriceTier {
  upTo: number
  unitPrice: Money
}

export type VendorId = 'google' | 'gateway019' | 'meta' | 'resend'

export type SkuId = 'translation' | 'placesAutocomplete' | 'placesDetails' | 'geocoding' | 'sms019Otp' | 'wa019Otp' | 'sim019' | 'waAuthLegacy' | 'waService' | 'resendEmail' | 'resendSim'

export interface MeteredSku {
  id: SkuId
  vendor: VendorId
  service: string
  unit: 'characters' | 'requests' | 'messages'
  usage: (counters: UsageCounters) => number
  /** Units free each month: 0 when every unit is billed, null when the service is always free. */
  freePerMonth: number | null
  /** Bands after the free allowance, in order; the last one is open-ended. Empty when always free. */
  tiers: PriceTier[]
  /** The count can be higher than what Google bills (see placesAutocomplete). */
  isUpperBound?: boolean
  note?: (counters: UsageCounters) => string | null
  /** Values for the translated note (admin translations `usage.note.<id>`), pre-formatted; the English `note` stays for tests and fallbacks. */
  noteParams?: (counters: UsageCounters) => Record<string, string>
  sourceUrl?: string
}

/** The last-resort rate, used only when no live or cached one exists (lib/usage/exchangeRate.server.ts). */
export const USD_TO_ILS = { rate: 3.7, verifiedAt: '2026-10' } as const

/** Share of a free allowance at which the meter turns amber, and red. */
export const THRESHOLDS = { warn: 0.8, over: 1 } as const

export const PRICES_VERIFIED_AT = '2026-11'

const usd = (amount: number): Money => ({ amount, currency: 'USD' })
const ils = (amount: number): Money => ({ amount, currency: 'ILS' })
const perThousand = (amount: number) => usd(amount / 1000)

// Google Maps Platform Essentials SKUs (since March 2025): 10,000 free calls
// a month per SKU, then volume bands priced per 1,000.
const ESSENTIALS_FREE = 10_000
const essentialsTiers = (prices: [number, number, number, number, number]): PriceTier[] => [
  { upTo: 100_000, unitPrice: perThousand(prices[0]) },
  { upTo: 500_000, unitPrice: perThousand(prices[1]) },
  { upTo: 1_000_000, unitPrice: perThousand(prices[2]) },
  { upTo: 5_000_000, unitPrice: perThousand(prices[3]) },
  { upTo: Infinity, unitPrice: perThousand(prices[4]) },
]

const MAPS_PRICING = 'https://developers.google.com/maps/billing-and-pricing/pricing'

export const SKUS: readonly MeteredSku[] = [
  {
    id: 'translation',
    vendor: 'google',
    service: 'Cloud Translation',
    unit: 'characters',
    // Language detection is billed by the character like translation.
    usage: (c) => c.google.translation.chars + c.google.translation.detectChars,
    freePerMonth: 500_000,
    tiers: [{ upTo: Infinity, unitPrice: usd(20 / 1_000_000) }],
    note: (c) => (c.google.translation.detectChars ? `incl. ${formatCount(c.google.translation.detectChars)} for language detection` : null),
    noteParams: (c) => ({ chars: formatCount(c.google.translation.detectChars) }),
    sourceUrl: 'https://cloud.google.com/translate/pricing',
  },
  {
    id: 'placesAutocomplete',
    vendor: 'google',
    service: 'Places Autocomplete',
    unit: 'requests',
    // Free when the session ends in a Place Details call (sessionsCompleted),
    // billed per request when it's abandoned: the server can't tell which, so
    // this is every request.
    usage: (c) => c.google.places.autocompleteRequests,
    freePerMonth: ESSENTIALS_FREE,
    tiers: essentialsTiers([2.83, 2.27, 1.7, 1.13, 0.57]),
    isUpperBound: true,
    note: (c) => `${formatCount(c.google.places.sessionsCompleted)} sessions ended in a pick (their requests are free)`,
    noteParams: (c) => ({ sessions: formatCount(c.google.places.sessionsCompleted) }),
    sourceUrl: MAPS_PRICING,
  },
  {
    id: 'placesDetails',
    vendor: 'google',
    service: 'Place Details (Essentials)',
    unit: 'requests',
    usage: (c) => c.google.places.detailsRequests,
    freePerMonth: ESSENTIALS_FREE,
    tiers: essentialsTiers([5, 4, 3, 1.5, 0.38]),
    note: () => 'One lookup per site language for each address picked',
    sourceUrl: MAPS_PRICING,
  },
  {
    id: 'geocoding',
    vendor: 'google',
    service: 'Geocoding',
    unit: 'requests',
    usage: (c) => c.google.geocoding.requests,
    freePerMonth: ESSENTIALS_FREE,
    tiers: essentialsTiers([5, 4, 3, 1.5, 0.38]),
    note: () => 'Nearby city lookups that missed the 30-day cache',
    sourceUrl: MAPS_PRICING,
  },
  {
    id: 'sms019Otp',
    vendor: 'gateway019',
    service: '019 SMS OTP',
    unit: 'messages',
    usage: (c) => c.gateway019.smsOtpSent,
    freePerMonth: 0,
    tiers: [{ upTo: Infinity, unitPrice: ils(0.02) }],
    note: () => 'Israeli numbers · counted when 019 accepts the send · the first 5 sends use 019\'s free bonus credits',
  },
  {
    id: 'wa019Otp',
    vendor: 'gateway019',
    service: '019 WhatsApp OTP',
    unit: 'messages',
    usage: (c) => c.gateway019.whatsappOtpSent,
    freePerMonth: 0,
    tiers: [{ upTo: Infinity, unitPrice: ils(0.075) }],
    note: () => 'International numbers · counted when 019 accepts the send',
  },
  {
    id: 'sim019',
    vendor: 'gateway019',
    service: '019 simulated sends',
    unit: 'messages',
    // The earlier whatsapp.simulated counter was the same thing, before 019 had its own.
    usage: (c) => c.gateway019.simulated + c.whatsapp.simulated,
    freePerMonth: null,
    tiers: [],
    note: () => 'Logged instead of sent while 019 is not live (DEV)',
  },
  {
    id: 'waAuthLegacy',
    vendor: 'meta',
    service: 'Legacy Meta OTP',
    unit: 'messages',
    usage: (c) => c.whatsapp.authSent,
    freePerMonth: 0,
    tiers: [{ upTo: Infinity, unitPrice: ils(0.12) }],
    note: () => 'Sent through Meta before OTPs moved to 019',
    sourceUrl: 'https://developers.facebook.com/docs/whatsapp/pricing',
  },
  {
    id: 'waService',
    vendor: 'meta',
    service: 'WhatsApp support replies',
    unit: 'messages',
    usage: (c) => c.whatsapp.serviceSent,
    freePerMonth: null,
    tiers: [],
    note: (c) => `Free inside the 24h service window · ${formatCount(c.whatsapp.inboundMessages)} member messages received`,
    noteParams: (c) => ({ inbound: formatCount(c.whatsapp.inboundMessages) }),
  },
  {
    id: 'resendEmail',
    vendor: 'resend',
    service: 'Resend newsletter emails',
    unit: 'messages',
    usage: (c) => c.resend.emailsSent,
    // Free plan: 3,000 emails a month. Past it the Pro plan ($20 for 50,000) applies, priced per email.
    freePerMonth: 3_000,
    tiers: [{ upTo: Infinity, unitPrice: usd(20 / 50_000) }],
    note: () => 'Newsletter campaigns and test sends · counted when Resend accepts the email',
    sourceUrl: 'https://resend.com/pricing',
  },
  {
    id: 'resendSim',
    vendor: 'resend',
    service: 'Resend simulated sends',
    unit: 'messages',
    usage: (c) => c.resend.simulated,
    freePerMonth: null,
    tiers: [],
    note: () => 'Logged instead of sent while Resend is not live (DEV)',
  },
]

/** Israeli VAT, applied uniformly to every metered line (self-assessed on foreign USD services). */
export const VAT_RATE = 0.18

/** Shekels of `money`; USD converts at `rate` (the live rate, or the 3.70 default when none is given). */
export function toIls(money: Money, rate: number = USD_TO_ILS.rate): number {
  return money.currency === 'ILS' ? money.amount : money.amount * rate
}

/**
 * Tranzila's contract (lib/usage/tranzilaCost.server.ts counts the month's paid orders): a flat monthly fee from `startMonth` on, a one-time
 * setup fee charged in `setupMonth`, and, on top, `perTransactionIls` per payment plus `percent` percentage points of the volume (1.2 means 1.2%).
 * The per-payment rates are 0 until they are final. Update everything here, in code. Net of VAT, like every other line.
 */
export interface TranzilaFee {
  perTransactionIls: number
  percent: number
  monthlyIls: number
  setupIls: number
  /** The first UTC month the monthly fee is charged ('YYYY-MM'). */
  startMonth: string
  /** The UTC month the one-time setup fee was charged. */
  setupMonth: string
}
export const TRANZILA_FEE: TranzilaFee = { perTransactionIls: 0, percent: 0, monthlyIls: 245.9, setupIls: 350, startMonth: '2026-11', setupMonth: '2026-11' }

/** The plan part of the month: the monthly fee from the start month on, plus the setup fee in its month (no payments needed). */
export function tranzilaPlanIls(month: string, fee: TranzilaFee = TRANZILA_FEE): { monthlyIls: number; setupIls: number } {
  return { monthlyIls: month >= fee.startMonth ? fee.monthlyIls : 0, setupIls: month === fee.setupMonth ? fee.setupIls : 0 }
}

export function tranzilaFeeIls(transactions: number, volumeIls: number, fee: Pick<TranzilaFee, 'perTransactionIls' | 'percent'> = TRANZILA_FEE): number {
  if (transactions <= 0) return 0
  return transactions * fee.perTransactionIls + (volumeIls * fee.percent) / 100
}

/** Everything Tranzila bills for the month: plan fees plus the per-payment fee. */
export function tranzilaMonthIls(month: string, transactions: number, volumeIls: number, fee: TranzilaFee = TRANZILA_FEE): number {
  const plan = tranzilaPlanIls(month, fee)
  return plan.monthlyIls + plan.setupIls + tranzilaFeeIls(transactions, volumeIls, fee)
}

export const vatIls = (netIls: number): number => netIls * VAT_RATE
export const withVatIls = (netIls: number): number => netIls * (1 + VAT_RATE)

/** The cost in shekels of `used` units: the free allowance, then each band in turn. */
export function netCostIls(sku: MeteredSku, used: number, rate: number = USD_TO_ILS.rate): number {
  if (sku.freePerMonth === null || used <= 0) return 0
  let cost = 0
  let from = sku.freePerMonth
  for (const tier of sku.tiers) {
    if (used <= from) break
    cost += (Math.min(used, tier.upTo) - from) * toIls(tier.unitPrice, rate)
    from = tier.upTo
  }
  return cost
}

/** What the same units would cost with no free allowance: the free ones at the first band's price. */
export function grossCostIls(sku: MeteredSku, used: number, rate: number = USD_TO_ILS.rate): number {
  const first = sku.tiers[0]
  if (sku.freePerMonth === null || !first || used <= 0) return 0
  return Math.min(used, sku.freePerMonth) * toIls(first.unitPrice, rate) + netCostIls(sku, used, rate)
}

const ILS = new Intl.NumberFormat('en-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const COUNT = new Intl.NumberFormat('en-US')

export function formatIls(amount: number): string {
  return ILS.format(amount)
}

const ILS_RATE = new Intl.NumberFormat('en-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: 2, maximumFractionDigits: 3 })

/** A per-unit price: two decimals, three when needed (0.075 ₪, not 0.08). */
export function formatIlsRate(amount: number): string {
  return ILS_RATE.format(amount)
}

export function formatCount(value: number): string {
  return COUNT.format(value)
}
