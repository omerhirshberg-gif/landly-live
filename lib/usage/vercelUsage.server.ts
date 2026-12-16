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

function config(): { token: string; team: string } | null {
  const token = process.env.VERCEL_BILLING_TOKEN?.trim()
  if (!token) return null
  return { token, team: process.env.VERCEL_TEAM_ID?.trim() || DEFAULT_TEAM }
}

/**
 * The team query parameter: a `team_...` id as is, anything else resolved to its id through GET /v2/teams. When the lookup is
 * refused (a token may read billing without being allowed to list teams) or finds nothing, the value goes as `slug`, which the
 * billing endpoint also accepts.
 */
async function teamParam(team: string, init: RequestInit, fetcher: typeof fetch): Promise<Record<string, string>> {
  if (team.startsWith('team_')) return { teamId: team }
  try {
    const res = await fetcher('https://api.vercel.com/v2/teams?limit=100', init)
    if (res.ok) {
      const body = (await res.json()) as { teams?: { id?: unknown; slug?: unknown }[] }
      const id = body.teams?.find((t) => t.slug === team || t.id === team)?.id
      if (typeof id === 'string' && id) return { teamId: id }
    }
  } catch {
    // Falls through to the slug; if Vercel is down, the charges request reports it.
  }
  return { slug: team }
}

/** Status and Vercel's error code only: the response's free text is never repeated into logs. */
async function failureMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null
  const raw = body?.error?.code
  const code = typeof raw === 'string' && /^[a-z_]{1,64}$/.test(raw) ? ` (${raw})` : ''
  const hint =
    res.status === 401 || res.status === 403 || res.status === 404
      ? '. Check that VERCEL_TEAM_ID names the team and that VERCEL_BILLING_TOKEN is scoped to the whole team: a project-scoped token cannot read team billing'
      : ''
  return `Vercel billing API answered HTTP ${res.status}${code}${hint}`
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
  // One deadline for the team lookup and the export together: a page load waits on both.
  const init: RequestInit = { headers: { Authorization: `Bearer ${cfg.token}` }, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }
  const query = new URLSearchParams({ from: new Date(now.getTime() - LOOKBACK_MS).toISOString(), to: now.toISOString(), ...(await teamParam(cfg.team, init, fetcher)) })
  const res = await fetcher(`https://api.vercel.com/v1/billing/charges?${query}`, init)
  if (!res.ok) throw new Error(await failureMessage(res))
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
