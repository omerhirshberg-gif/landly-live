import 'server-only'
import { getAdminDb, getAdminProjectId } from '@/lib/firebase/admin'
import type { VercelMeter, VercelSnapshot } from './usageReport'

// Vercel Pro's usage this billing cycle, for the Vercel Pro row on /admin/system/costs. Read from Vercel's FOCUS billing export
// (GET /v1/billing/charges: one JSON charge per line, one row per product per day, each row naming its billing period) and cached in
// system_config/vercel_usage: the daily cron refreshes it, and so does a page load that finds it over a day old.

export const VERCEL_USAGE_DOC = 'system_config/vercel_usage'
export const INCLUDED_LIMIT_USD = 20
const STALE_MS = 24 * 60 * 60 * 1000
/** After a failed fetch, page loads leave Vercel alone for this long. */
const RETRY_MS = 15 * 60 * 1000
const TIMEOUT_MS = 8000
/** Longer than any monthly cycle, so the current one is always whole. */
const LOOKBACK_MS = 35 * 24 * 60 * 60 * 1000
const DEFAULT_TEAM = 'landly-app'

function config(): { token: string; team: { param: 'teamId' | 'slug'; value: string } } | null {
  const token = process.env.VERCEL_BILLING_TOKEN?.trim()
  if (!token) return null
  const team = process.env.VERCEL_TEAM_ID?.trim() || DEFAULT_TEAM
  return { token, team: { param: team.startsWith('team_') ? 'teamId' : 'slug', value: team } }
}

const cents = (value: number) => Math.round(value * 100) / 100

/** The snapshot of the billing period containing `now`, from the export's JSONL. Throws when no row belongs to it. */
export function parseCharges(jsonl: string, now: Date): VercelSnapshot {
  let total = 0
  let cycle: { start: string; end: string } | null = null
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue
    const row = JSON.parse(line) as Record<string, unknown>
    const start = Date.parse(String(row.BillingPeriodStart))
    const end = Date.parse(String(row.BillingPeriodEnd))
    if (!(start <= now.getTime() && now.getTime() < end)) continue
    cycle ??= { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
    // The platform fee, seats and taxes are not usage and don't draw on the credit.
    if (row.ChargeCategory !== 'Usage') continue
    const currency = row.BillingCurrency
    if (currency !== undefined && currency !== 'USD') throw new Error('unexpected billing currency')
    // EffectiveCost includes what credits covered; BilledCost would already have them taken off.
    const cost = Number(row.EffectiveCost)
    if (!Number.isFinite(cost)) throw new Error('unexpected EffectiveCost')
    total += cost
  }
  if (!cycle) throw new Error('no charges in the current billing period')
  total = Math.max(0, total)
  return {
    fetchedAt: now.toISOString(),
    cycleStart: cycle.start,
    cycleEnd: cycle.end,
    includedUsedUsd: cents(Math.min(total, INCLUDED_LIMIT_USD)),
    includedLimitUsd: INCLUDED_LIMIT_USD,
    overageUsd: cents(Math.max(0, total - INCLUDED_LIMIT_USD)),
  }
}

function parseStored(data: Record<string, unknown> | undefined, now: Date): VercelSnapshot | null {
  if (!data) return null
  const { fetchedAt, cycleStart, cycleEnd, includedUsedUsd, includedLimitUsd, overageUsd } = data
  if (typeof fetchedAt !== 'string' || typeof cycleStart !== 'string' || typeof cycleEnd !== 'string') return null
  if (typeof includedUsedUsd !== 'number' || typeof includedLimitUsd !== 'number' || typeof overageUsd !== 'number') return null
  // Last cycle's figures say nothing about this one.
  if (!(Date.parse(cycleEnd) > now.getTime())) return null
  return { fetchedAt, cycleStart, cycleEnd, includedUsedUsd, includedLimitUsd, overageUsd }
}

/** Fetches the current cycle from Vercel and stores it. Throws on any failure; the message never contains the token. */
export async function refreshVercelSnapshot(now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<VercelSnapshot> {
  const cfg = config()
  if (!cfg) throw new Error('VERCEL_BILLING_TOKEN is not set')
  const query = new URLSearchParams({ from: new Date(now.getTime() - LOOKBACK_MS).toISOString(), to: now.toISOString(), [cfg.team.param]: cfg.team.value })
  const res = await fetcher(`https://api.vercel.com/v1/billing/charges?${query}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Vercel billing API answered HTTP ${res.status}`)
  const snapshot = parseCharges(await res.text(), now)
  await getAdminDb().doc(VERCEL_USAGE_DOC).set({ ...snapshot, projectId: getAdminProjectId(), lastAttemptAt: now.getTime() })
  return snapshot
}

/** The meter for the costs page: the stored snapshot, refreshed first when it is over a day old. Never throws. */
export async function loadVercelMeter(now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<VercelMeter> {
  if (!config()) return { state: 'notConfigured' }
  let stored: VercelSnapshot | null = null
  let lastAttempt = 0
  try {
    const snap = await getAdminDb().doc(VERCEL_USAGE_DOC).get()
    const data = snap.exists ? snap.data() : undefined
    stored = parseStored(data, now)
    lastAttempt = typeof data?.lastAttemptAt === 'number' ? data.lastAttemptAt : 0
  } catch (error) {
    console.error('[vercel-usage] reading the snapshot failed', error)
    return { state: 'unreachable' }
  }
  if (stored && now.getTime() - Date.parse(stored.fetchedAt) < STALE_MS) return { state: 'live', snapshot: stored }
  if (now.getTime() - lastAttempt >= RETRY_MS) {
    try {
      return { state: 'live', snapshot: await refreshVercelSnapshot(now, fetcher) }
    } catch (error) {
      console.error('[vercel-usage] refresh failed:', error instanceof Error ? error.message : 'unknown error')
      await getAdminDb().doc(VERCEL_USAGE_DOC).set({ lastAttemptAt: now.getTime() }, { merge: true }).catch(() => undefined)
    }
  }
  // An older snapshot of this same cycle still beats no figure; its "last synced" time says how old it is.
  return stored ? { state: 'live', snapshot: stored } : { state: 'unreachable' }
}
