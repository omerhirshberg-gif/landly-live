import { DEFAULT_SUBSCRIPTIONS, normalizeSubscriptions, priceOf, VERCEL_PRO_ID, type FixedSubscription } from './fixedSubscriptions'
import { grossCostIls, netCostIls, PRICES_VERIFIED_AT, SKUS, THRESHOLDS, toIls, TRANZILA_FEE, tranzilaMonthIls, tranzilaPlanIls, USD_TO_ILS, vatIls, withVatIls, type Money, type MeteredSku, type SkuId, type VendorId } from './pricing'
import { buildQuota, freeCreditsLeft, QUOTA_CHANNELS, type QuotaChannel, type QuotaInput, type QuotaReport } from './quota'
import { countersOf, emptyCounters, isMonthKey, usageEnvOf, type UsageCounters, type UsageEnv } from './usageTypes'

// One month of this deployment's own counters, priced for
// /admin/system/costs: Vercel Production shows the PROD project, local and
// Preview their own DEV project. Pure (no I/O), so the route stays thin and
// the arithmetic is unit-tested.

export interface FxInfo {
  usdToIls: number
  /** When the rate was published or fetched (ISO); null for the built-in default. */
  updatedAt: string | null
  source: 'boi' | 'frankfurter' | 'default'
  /** True when a live fetch failed and an older stored rate is used. */
  stale: boolean
  verifiedAt: string
}

export const DEFAULT_FX: FxInfo = { usdToIls: USD_TO_ILS.rate, updatedAt: null, source: 'default', stale: false, verifiedAt: USD_TO_ILS.verifiedAt }

/** How a meter reads: green, amber from 80% of the allowance, red once units are billed. */
export type MeterStatus = 'ok' | 'warn' | 'over'

export interface UsageLine {
  skuId: SkuId
  vendor: MeteredSku['vendor']
  service: string
  unit: MeteredSku['unit']
  used: number
  /** 0: every unit is billed; null: always free. */
  freeAllowance: number | null
  billable: number
  grossIls: number
  netIls: number
  /** used / freeAllowance (uncapped), or null when there is no allowance to measure against. */
  coverage: number | null
  status: MeterStatus
  isUpperBound: boolean
  /** Combined view only: the units each environment contributed (null: that side could not be read). */
  byEnv?: { prod: number | null; dev: number | null }
  note: string | null
  /** Pre-formatted values for the translated note (`usage.note.<skuId>`). */
  noteParams: Record<string, string>
}

/** The lines of one vendor, with their subtotals. */
export interface UsageGroup {
  vendor: VendorId
  label: string
  lines: UsageLine[]
  grossIls: number
  netIls: number
}

/** Net, VAT and gross (net plus 18% VAT) in shekels. */
export interface Outlay {
  netIls: number
  vatIls: number
  grossIls: number
}

export const outlayOf = (netIls: number): Outlay => ({ netIls, vatIls: vatIls(netIls), grossIls: withVatIls(netIls) })

/** The month's real card payments (lib/usage/tranzilaCost.server.ts). */
export interface TranzilaUsage {
  configured: boolean
  transactions: number
  volumeIls: number
  /** The orders could not be read: the fee shown is 0, not known. */
  unavailable: boolean
}

export const NO_TRANZILA: TranzilaUsage = { configured: false, transactions: 0, volumeIls: 0, unavailable: false }

export type FixedStatus = 'billed' | 'inactive' | 'free' | 'over' | 'notConfigured' | 'active'

/** The live Vercel Pro credit meter (lib/usage/vercelUsage.server.ts). */
export interface VercelSnapshot {
  fetchedAt: string
  cycleStart: string
  cycleEnd: string
  includedUsedUsd: number
  includedLimitUsd: number
  overageUsd: number
}
export type VercelMeter = { state: 'live'; snapshot: VercelSnapshot } | { state: 'notConfigured' | 'unreachable' }

/** The price an admin edits on a row: what the Edit form opens with, and whether it was ever saved. */
export interface FixedPlan {
  amount: number
  currency: Money['currency']
  active: boolean
  stored: boolean
}

/** One row of "Fixed Subscriptions & Platform Tiers". Every row counts toward the fixed subtotal. */
export interface FixedLine {
  id: string
  kind: 'subscription' | 'resend' | 'tranzila'
  label: string
  status: FixedStatus
  /** The plan price shown under the name (subscriptions, and Resend once a paid plan is set). */
  price: Money | null
  plan: FixedPlan
  /** Vercel Pro, current month only: the live credit meter. */
  vercel?: VercelMeter
  /** Billed this month in shekels, net of VAT. */
  netIls: number
  /** Resend: emails sent against the free allowance. */
  used: number | null
  freeAllowance: number | null
  /** Tranzila: paid orders and their volume. */
  transactions: number | null
  volumeIls: number | null
  /** Tranzila: the flat monthly fee and the one-time setup fee billed in this month (0: none this month). */
  monthlyIls: number | null
  setupIls: number | null
  unavailable: boolean
}

/** Which environments a report covers: both added together (the real bill), or one environment priced on its own. */
export type UsageScope = 'combined' | 'prod' | 'dev'
export const USAGE_SCOPES: readonly UsageScope[] = ['combined', 'prod', 'dev']
export const isUsageScope = (value: unknown): value is UsageScope => value === 'combined' || value === 'prod' || value === 'dev'

/** The two environments of the shared billing accounts. */
export type UsageSide = 'prod' | 'dev'
export const peerSide = (side: UsageSide): UsageSide => (side === 'prod' ? 'dev' : 'prod')

/** `local`: read from this deployment's own project; `peer`: read over the signed bridge. */
export type SourceStatus = 'local' | 'peer' | 'unavailable' | 'unconfigured'
export interface SourceState {
  status: SourceStatus
  projectId: string | null
}
export const isSourceLive = (state: SourceState): boolean => state.status === 'local' || state.status === 'peer'

/** One project's raw units for a month: all that crosses the bridge, never money and never a credential. */
export interface UsageSource {
  projectId: string
  month: string
  months: string[]
  counters: UsageCounters
  /** Lifetime 019 sends per channel. */
  lifetime: Record<QuotaChannel, number>
  /** Lifetime 019 sends of the months BEFORE `month`: what already used the free bonus credits (missing from an older peer: derived). */
  lifetimeBefore: Record<QuotaChannel, number>
  /** The stored 019 package quota (missing: the default). */
  quota: Partial<Record<QuotaChannel, number>>
  tranzila: TranzilaUsage
  subscriptions: FixedSubscription[]
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

/** An untrusted peer answer made safe, or null when it is not a usage source. Never throws. */
export function parseUsageSource(raw: unknown): UsageSource | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.projectId !== 'string' || !isMonthKey(r.month)) return null
  const tr = (r.tranzila && typeof r.tranzila === 'object' ? r.tranzila : {}) as Record<string, unknown>
  const life = (r.lifetime && typeof r.lifetime === 'object' ? r.lifetime : {}) as Record<string, unknown>
  const quota = (r.quota && typeof r.quota === 'object' ? r.quota : {}) as Record<string, unknown>
  const lifetime = { sms: count(life.sms), whatsapp: count(life.whatsapp) }
  const before = (r.lifetimeBefore && typeof r.lifetimeBefore === 'object' ? r.lifetimeBefore : null) as Record<string, unknown> | null
  const counters = countersOf(r.counters)
  // An older peer sends no per-month split: assume the month is the newest, so everything else came before it.
  const monthSent = { sms: counters.gateway019.smsOtpSent, whatsapp: counters.gateway019.whatsappOtpSent }
  const lifetimeBefore = {
    sms: before ? count(before.sms) : Math.max(0, lifetime.sms - monthSent.sms),
    whatsapp: before ? count(before.whatsapp) : Math.max(0, lifetime.whatsapp - monthSent.whatsapp),
  }
  return {
    projectId: r.projectId,
    month: r.month,
    months: Array.isArray(r.months) ? r.months.filter(isMonthKey).slice(0, 48) : [],
    counters,
    lifetime,
    lifetimeBefore,
    quota: Object.fromEntries(QUOTA_CHANNELS.flatMap((c) => (typeof quota[c] === 'number' ? [[c, quota[c]]] : []))),
    tranzila: { configured: tr.configured === true, transactions: count(tr.transactions), volumeIls: count(tr.volumeIls), unavailable: tr.unavailable === true },
    subscriptions: normalizeSubscriptions(r.subscriptions),
  }
}

/** Every counter of every part added up (the units the shared free tiers are measured against). */
export function sumCounters(parts: readonly UsageCounters[]): UsageCounters {
  const total = emptyCounters() as unknown as Record<string, Record<string, unknown>>
  for (const part of parts) {
    for (const [group, values] of Object.entries(part as unknown as Record<string, Record<string, unknown>>)) {
      for (const [key, value] of Object.entries(values)) {
        if (typeof value === 'number') total[group]![key] = (total[group]![key] as number) + value
        else if (value && typeof value === 'object') {
          const child = (total[group]![key] ?? {}) as Record<string, number>
          for (const [leaf, n] of Object.entries(value as Record<string, number>)) child[leaf] = (child[leaf] ?? 0) + n
          total[group]![key] = child
        }
      }
    }
  }
  return total as unknown as UsageCounters
}

export interface UsageReport {
  month: string
  /** Months with counters, newest first, always including `month` and the current one. */
  months: string[]
  /** The projects the figures come from (both, joined with ` + `, when combined). */
  projectId: string
  /** The deployment that built the report: editing fixed fees and the 019 quota is only allowed on `prod`. */
  environment: UsageEnv
  /** What the figures cover (see UsageScope). */
  scope: UsageScope
  /** How each environment was read; the other side may be unavailable without failing the report. */
  sources: Record<UsageSide, SourceState>
  groups: UsageGroup[]
  totals: { grossIls: number; netIls: number; freeCoveragePct: number; otpSent: number }
  /** Fixed plan fees and platform tiers, Resend included (with its overage past the free tier). */
  fixed: { lines: FixedLine[]; netIls: number }
  /** What the month costs: metered APIs, fixed subscriptions, and both together. */
  outlay: { metered: Outlay; fixed: Outlay; total: Outlay }
  /** The purchased 019 packages against lifetime sends (never reset, not tied to `month`). */
  quota: QuotaReport
  /** The USD/ILS rate every dollar price was converted at, and where and when it came from. */
  fx: FxInfo
  /** Aliases of `fx.usdToIls` and `fx.updatedAt` for existing callers. */
  usdToIlsRate: number
  rateUpdatedAt: string | null
  pricesVerifiedAt: string
  generatedAt: string
}

const VENDORS: { vendor: VendorId; label: string }[] = [
  { vendor: 'google', label: 'Google Cloud' },
  { vendor: 'gateway019', label: '019 Gateway' },
  { vendor: 'meta', label: 'Meta WhatsApp' },
]

const SHOWN_WHEN_USED: readonly SkuId[] = ['sim019', 'waAuthLegacy']

export function meterStatus(coverage: number | null, billable: number): MeterStatus {
  if (coverage === null) return 'ok'
  if (coverage >= THRESHOLDS.over && billable > 0) return 'over'
  if (coverage >= THRESHOLDS.warn) return 'warn'
  return 'ok'
}

export function usageLine(sku: MeteredSku, counters: UsageCounters, rate: number = USD_TO_ILS.rate, freeCredits?: number): UsageLine {
  const used = sku.usage(counters)
  // A lifetime free bonus (019 SMS: 5 credits) replaces the monthly allowance with what is left of it this month, so the cost maths below stay one path.
  if (freeCredits !== undefined && sku.freePerMonth !== null) sku = { ...sku, freePerMonth: freeCredits }
  const free = sku.freePerMonth
  const billable = free === null ? 0 : Math.max(0, used - free)
  const coverage = free ? used / free : null
  return {
    skuId: sku.id,
    vendor: sku.vendor,
    service: sku.service,
    unit: sku.unit,
    used,
    freeAllowance: free,
    billable,
    grossIls: grossCostIls(sku, used, rate),
    netIls: netCostIls(sku, used, rate),
    coverage,
    status: meterStatus(coverage, billable),
    isUpperBound: !!sku.isUpperBound,
    note: sku.note?.(counters) ?? null,
    noteParams: sku.noteParams?.(counters) ?? {},
  }
}

const sum = (lines: UsageLine[], key: 'grossIls' | 'netIls') => lines.reduce((total, line) => total + line[key], 0)

export interface UnifiedMeta {
  scope: UsageScope
  /** The deployment that built the report. */
  environment: UsageEnv
  sources: Record<UsageSide, SourceState>
  /** Combined view: each side's own counters, for the PROD / DEV split of every row (null: unreadable). */
  perEnv?: Record<UsageSide, UsageCounters | null>
}

export function buildUsageReport(input: { month: string; months: string[]; projectId: string; counters: UsageCounters; now?: Date; quota?: QuotaInput; lifetimeBefore?: Partial<Record<QuotaChannel, number>>; fx?: FxInfo; subscriptions?: readonly FixedSubscription[]; tranzila?: TranzilaUsage; unified?: UnifiedMeta }): UsageReport {
  const fx = input.fx ?? DEFAULT_FX
  const now = input.now ?? new Date()
  // Shown only when there is something to show: simulated sends (DEV, or a misconfigured PROD) and
  // the Meta OTPs of months before OTPs moved to 019.
  const perEnv = input.unified?.perEnv
  const sideUsage = (sku: MeteredSku, counters: UsageCounters | null | undefined) => (counters ? sku.usage(counters) : null)
  const lines = SKUS.map((sku) => {
    // The 5 free 019 SMS credits are the account's first sends ever, so what is left of them depends on the sends of earlier months.
    const freeCredits = sku.id === 'sms019Otp' && input.lifetimeBefore ? freeCreditsLeft('sms', input.lifetimeBefore.sms ?? 0) : undefined
    const line = usageLine(sku, input.counters, fx.usdToIls, freeCredits)
    return perEnv ? { ...line, byEnv: { prod: sideUsage(sku, perEnv.prod), dev: sideUsage(sku, perEnv.dev) } } : line
  }).filter((line) => !SHOWN_WHEN_USED.includes(line.skuId) || line.used > 0)
  // Resend is shown once, as a platform tier (buildFixed), so its lines are in neither the breakdown nor the metered totals.
  const resend = lines.find((line) => line.skuId === 'resendEmail')
  const metered = lines.filter((line) => line.vendor !== 'resend')
  const groups: UsageGroup[] = VENDORS.map(({ vendor, label }) => {
    const own = lines.filter((line) => line.vendor === vendor)
    return { vendor, label, lines: own, grossIls: sum(own, 'grossIls'), netIls: sum(own, 'netIls') }
  })
  const meteredGross = sum(metered, 'grossIls')
  const meteredNet = sum(metered, 'netIls')
  const grossIls = meteredGross
  const netIls = meteredNet
  const fixed = buildFixed(input.subscriptions ?? DEFAULT_SUBSCRIPTIONS, input.tranzila ?? NO_TRANZILA, resend, fx.usdToIls, input.month, input.unified?.scope !== 'dev')
  const months = [...new Set([...input.months, input.month, now.toISOString().slice(0, 7)])].sort().reverse()
  const own = usageEnvOf(input.projectId)
  const unified: UnifiedMeta = input.unified ?? {
    // A single project's report: the legacy shape, which covers its own environment only.
    scope: own === 'prod' ? 'prod' : 'dev',
    environment: own,
    sources: { prod: { status: own === 'prod' ? 'local' : 'unconfigured', projectId: own === 'prod' ? input.projectId : null }, dev: { status: own === 'prod' ? 'unconfigured' : 'local', projectId: own === 'prod' ? null : input.projectId } },
  }
  return {
    month: input.month,
    months,
    projectId: input.projectId,
    environment: unified.environment,
    scope: unified.scope,
    sources: unified.sources,
    groups,
    totals: {
      grossIls,
      netIls,
      freeCoveragePct: meteredGross > 0 ? Math.round((1 - meteredNet / meteredGross) * 100) : 100,
      otpSent: input.counters.gateway019.smsOtpSent + input.counters.gateway019.whatsappOtpSent,
    },
    fixed,
    outlay: { metered: outlayOf(meteredNet), fixed: outlayOf(fixed.netIls), total: outlayOf(meteredNet + fixed.netIls) },
    quota: buildQuota(input.quota),
    fx,
    usdToIlsRate: fx.usdToIls,
    rateUpdatedAt: fx.updatedAt,
    pricesVerifiedAt: PRICES_VERIFIED_AT,
    generatedAt: now.toISOString(),
  }
}

/** Rows that exist whether or not anything is stored for them; a stored item with one of these ids is that row's edited price. */
const TIER_IDS: readonly string[] = ['resend', 'tranzila']

/** Plan fees at the live rate, Resend (free tier, its overage, or an edited plan price), and Tranzila's fees. */
function buildFixed(subscriptions: readonly FixedSubscription[], tranzila: TranzilaUsage, resend: UsageLine | undefined, rate: number, month: string, planFees: boolean): { lines: FixedLine[]; netIls: number } {
  const none = { used: null, freeAllowance: null, transactions: null, volumeIls: null, monthlyIls: null, setupIls: null, unavailable: false }
  const planOf = (item: FixedSubscription | undefined, fallback: Money): FixedPlan => (item ? { amount: item.amount, currency: item.currency, active: item.active, stored: true } : { ...fallback, active: true, stored: false })
  const out: FixedLine[] = subscriptions.filter((item) => !TIER_IDS.includes(item.id)).map((item) => ({
    ...none,
    id: item.id,
    kind: 'subscription',
    label: item.label,
    status: item.active ? 'billed' : 'inactive',
    price: priceOf(item),
    plan: planOf(item, priceOf(item)),
    netIls: item.active ? toIls(priceOf(item), rate) : 0,
  }))
  // A saved, active price above zero is a paid Resend plan; until then the free tier applies and only the emails past it cost money.
  const resendPlan = planOf(subscriptions.find((item) => item.id === 'resend'), { amount: 0, currency: 'USD' })
  const paid = resendPlan.active && resendPlan.amount > 0
  out.push({
    ...none,
    id: 'resend',
    kind: 'resend',
    label: 'Resend',
    status: paid ? 'billed' : resend && resend.billable > 0 ? 'over' : 'free',
    price: paid ? priceOf(resendPlan) : null,
    plan: resendPlan,
    netIls: paid ? toIls(priceOf(resendPlan), rate) : (resend?.netIls ?? 0),
    used: resend?.used ?? 0,
    freeAllowance: resend?.freeAllowance ?? null,
  })
  // The contract fees are billed whether or not the terminal is live yet; they belong to the shared account, so the DEV-only view carries none.
  const contract = planFees ? tranzilaPlanIls(month) : { monthlyIls: 0, setupIls: 0 }
  const tranzilaPlan = planOf(subscriptions.find((item) => item.id === 'tranzila'), { amount: TRANZILA_FEE.monthlyIls, currency: 'ILS' })
  const monthlyIls = tranzilaPlan.stored && contract.monthlyIls > 0 ? (tranzilaPlan.active ? toIls(priceOf(tranzilaPlan), rate) : 0) : contract.monthlyIls
  const fee = planFees ? tranzilaMonthIls(month, tranzila.configured ? tranzila.transactions : 0, tranzila.configured ? tranzila.volumeIls : 0) - contract.monthlyIls + monthlyIls : 0
  out.push({
    ...none,
    id: 'tranzila',
    kind: 'tranzila',
    label: 'Tranzila',
    status: tranzila.configured ? 'active' : 'notConfigured',
    price: null,
    plan: tranzilaPlan,
    netIls: fee,
    monthlyIls,
    setupIls: contract.setupIls,
    transactions: tranzila.configured ? tranzila.transactions : null,
    volumeIls: tranzila.configured ? tranzila.volumeIls : null,
    unavailable: tranzila.unavailable,
  })
  return { lines: out, netIls: out.reduce((total, line) => total + line.netIls, 0) }
}

/**
 * The report with the live Vercel meter on its Vercel Pro row. The meter describes the running billing cycle, so only the current
 * month takes it; on-demand usage past the included credit is added to the row, the fixed subtotal and the grand total.
 */
export function withVercelMeter(report: UsageReport, meter: VercelMeter, now: Date = new Date()): UsageReport {
  if (report.scope === 'dev' || report.month !== now.toISOString().slice(0, 7)) return report
  let overageIls = 0
  const lines = report.fixed.lines.map((line) => {
    if (line.id !== VERCEL_PRO_ID) return line
    if (meter.state === 'live' && line.status === 'billed') overageIls = meter.snapshot.overageUsd * report.fx.usdToIls
    return { ...line, vercel: meter, netIls: line.netIls + overageIls }
  })
  const fixedNet = report.fixed.netIls + overageIls
  return { ...report, fixed: { lines, netIls: fixedNet }, outlay: { ...report.outlay, fixed: outlayOf(fixedNet), total: outlayOf(report.outlay.metered.netIls + fixedNet) } }
}

/** Every line of the report, in group order. */
export function reportLines(report: Pick<UsageReport, 'groups'>): UsageLine[] {
  return report.groups.flatMap((group) => group.lines)
}

/** The environments' sources as read: null when that side could not be read. */
export interface UnifiedInput {
  month: string
  scope: UsageScope
  /** The deployment building the report. */
  own: UsageSide
  environment: UsageEnv
  sides: Record<UsageSide, UsageSource | null>
  sources: Record<UsageSide, SourceState>
  fx?: FxInfo
  now?: Date
}

/**
 * Sums the chosen environments' raw units FIRST and prices them once, so the free tiers both projects share (500k translated
 * characters, 10k calls per Places SKU, ...) are used up once, like the real invoice. One environment alone is priced on its own.
 * Fixed plans (Vercel Pro) come from ONE list, PROD's, and are never added twice; the 019 package is one purchase (PROD's quota)
 * measured against both environments' lifetime sends.
 */
export function buildUnifiedReport(input: UnifiedInput): UsageReport {
  const { scope, sides } = input
  const chosen = (scope === 'combined' ? (['prod', 'dev'] as const) : ([scope] as const)).flatMap((side) => (sides[side] ? [sides[side]!] : []))
  const reference = chosen[0] ?? sides[input.own] ?? sides[peerSide(input.own)]
  const subscriptions = scope === 'dev' ? [] : (sides.prod ?? sides[input.own] ?? undefined)?.subscriptions
  const quotaFrom = sides.prod ?? chosen[0]
  const sum = (pick: (source: UsageSource) => number) => chosen.reduce((total, source) => total + pick(source), 0)
  const projects = chosen.map((source) => source.projectId)
  return buildUsageReport({
    month: input.month,
    months: [...new Set(chosen.flatMap((source) => source.months))].sort().reverse(),
    projectId: projects.length ? projects.join(' + ') : (reference?.projectId ?? ''),
    counters: sumCounters(chosen.map((source) => source.counters)),
    fx: input.fx,
    now: input.now,
    subscriptions,
    tranzila: {
      configured: chosen.some((source) => source.tranzila.configured),
      transactions: sum((source) => source.tranzila.transactions),
      volumeIls: sum((source) => source.tranzila.volumeIls),
      unavailable: chosen.some((source) => source.tranzila.unavailable),
    },
    lifetimeBefore: { sms: sum((source) => source.lifetimeBefore.sms), whatsapp: sum((source) => source.lifetimeBefore.whatsapp) },
    quota: { sent: { sms: sum((source) => source.lifetime.sms), whatsapp: sum((source) => source.lifetime.whatsapp) }, quota: { sms: quotaFrom?.quota.sms, whatsapp: quotaFrom?.quota.whatsapp } },
    unified: {
      scope,
      environment: input.environment,
      sources: input.sources,
      perEnv: scope === 'combined' ? { prod: sides.prod?.counters ?? null, dev: sides.dev?.counters ?? null } : undefined,
    },
  })
}
