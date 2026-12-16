import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

const db = vi.hoisted(() => ({ stored: undefined as Record<string, unknown> | undefined, writes: [] as Record<string, unknown>[] }))
vi.mock('@/lib/firebase/admin', () => ({
  getAdminProjectId: () => 'landly-be752',
  getAdminDb: () => ({
    doc: () => ({
      get: async () => ({ exists: db.stored !== undefined, data: () => db.stored }),
      set: async (value: Record<string, unknown>) => void db.writes.push(value),
    }),
  }),
}))

import { GET } from '@/app/api/cron/vercel-usage/route'
import { loadVercelMeter, parseCharges, refreshVercelSnapshot } from '@/lib/usage/vercelUsage.server'
import { buildUsageReport, withVercelMeter, type VercelMeter } from '@/lib/usage/usageReport'
import { emptyCounters } from '@/lib/usage/usageTypes'

const NOW = new Date('2026-12-16T12:00:00Z')
const period = { BillingPeriodStart: '2026-12-05T08:00:00Z', BillingPeriodEnd: '2027-01-05T08:00:00Z', BillingCurrency: 'USD' }
const row = (EffectiveCost: number, extra: Record<string, unknown> = {}) => JSON.stringify({ ...period, ChargeCategory: 'Usage', EffectiveCost, BilledCost: 0, ...extra })
const jsonl = (...rows: string[]) => rows.join('\n') + '\n'
const answering = (body: string, status = 200) =>
  vi.fn(async (url: string) => (String(url).includes('/v2/teams') ? Response.json({ teams: [] }) : new Response(body, { status }))) as unknown as typeof fetch
const stored = (fetchedAt: string, cycleEnd = '2027-01-05T08:00:00Z') => ({ fetchedAt, cycleStart: '2026-12-05T08:00:00Z', cycleEnd, includedUsedUsd: 1.5, includedLimitUsd: 20, overageUsd: 0 })

beforeEach(() => {
  db.stored = undefined
  db.writes = []
  vi.stubEnv('VERCEL_BILLING_TOKEN', 'test-token')
  vi.stubEnv('VERCEL_TEAM_ID', 'landly-app')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('parseCharges', () => {
  it('adds up the usage of the period containing now, before credits', () => {
    expect(parseCharges(jsonl(row(1.2), row(1.44)), NOW)).toEqual({
      fetchedAt: NOW.toISOString(), cycleStart: '2026-12-05T08:00:00.000Z', cycleEnd: '2027-01-05T08:00:00.000Z', includedUsedUsd: 2.64, includedLimitUsd: 20, overageUsd: 0,
    })
  })
  it('splits what is past the $20 credit into overage', () => {
    expect(parseCharges(jsonl(row(15), row(12.35)), NOW)).toMatchObject({ includedUsedUsd: 20, overageUsd: 7.35 })
  })
  it('leaves out other periods and rows that are not usage', () => {
    const previous = row(99, { BillingPeriodStart: '2026-11-05T08:00:00Z', BillingPeriodEnd: '2026-12-05T08:00:00Z' })
    expect(parseCharges(jsonl(previous, row(20, { ChargeCategory: 'Purchase' }), row(3)), NOW)).toMatchObject({ includedUsedUsd: 3, overageUsd: 0 })
  })
  it.each([
    ['nothing at all', ''],
    ['a body that is not JSONL', '<html>'],
    ['a cost that is not a number', jsonl(row(1, { EffectiveCost: 'n/a' }))],
    ['another currency', jsonl(row(1, { BillingCurrency: 'MIU' }))],
  ])('refuses %s', (_name, body) => {
    expect(() => parseCharges(body, NOW)).toThrow()
  })
})

describe('refreshVercelSnapshot', () => {
  const TEAMS = 'https://api.vercel.com/v2/teams?limit=100'
  const routed = (teams: () => Response, charges = () => new Response(jsonl(row(2.64)))) =>
    vi.fn(async (url: string) => (url === TEAMS ? teams() : charges())) as unknown as typeof fetch
  const listing = (...list: { id: string; slug: string }[]) => () => Response.json({ teams: list })
  const urls = (fetcher: typeof fetch) => vi.mocked(fetcher).mock.calls.map((c) => String(c[0]))
  const chargesQuery = (fetcher: typeof fetch) => new URL(urls(fetcher).at(-1)!).searchParams

  it('uses a team_ id as is, without a lookup, and stores the snapshot', async () => {
    vi.stubEnv('VERCEL_TEAM_ID', 'team_abc123')
    const fetcher = routed(listing())
    await refreshVercelSnapshot(NOW, fetcher)
    expect(urls(fetcher)).toHaveLength(1)
    expect(urls(fetcher)[0]).toContain('https://api.vercel.com/v1/billing/charges?')
    expect(chargesQuery(fetcher).get('teamId')).toBe('team_abc123')
    expect(db.writes[0]).toMatchObject({ includedUsedUsd: 2.64, projectId: 'landly-be752' })
  })
  it('resolves the landly-app slug to its team id', async () => {
    const fetcher = routed(listing({ id: 'team_other', slug: 'other' }, { id: 'team_abc123', slug: 'landly-app' }))
    await refreshVercelSnapshot(NOW, fetcher)
    expect(chargesQuery(fetcher).get('teamId')).toBe('team_abc123')
    expect(chargesQuery(fetcher).has('slug')).toBe(false)
  })
  it('matches an id that has no team_ prefix', async () => {
    vi.stubEnv('VERCEL_TEAM_ID', 'legacyId')
    const fetcher = routed(listing({ id: 'legacyId', slug: 'landly-app' }))
    await refreshVercelSnapshot(NOW, fetcher)
    expect(chargesQuery(fetcher).get('teamId')).toBe('legacyId')
  })
  it.each([
    ['listing is forbidden', () => new Response('', { status: 403 })],
    ['listing answers 404', () => new Response('', { status: 404 })],
    ['no team matches', listing({ id: 'team_other', slug: 'other' })],
    ['the listing is not JSON', () => new Response('<html>')],
    ['the listing request throws', (): Response => { throw new Error('network') }],
  ])('falls back to slug= when %s', async (_name, teams) => {
    const fetcher = routed(teams)
    await refreshVercelSnapshot(NOW, fetcher)
    expect(chargesQuery(fetcher).get('slug')).toBe('landly-app')
    expect(chargesQuery(fetcher).has('teamId')).toBe(false)
  })
  it('sends the token only in the header', async () => {
    const fetcher = routed(listing())
    await refreshVercelSnapshot(NOW, fetcher)
    for (const [url, init] of vi.mocked(fetcher).mock.calls) {
      expect(String(url)).not.toContain('test-token')
      expect((init as RequestInit).headers).toEqual({ Authorization: 'Bearer test-token' })
    }
  })
  it.each([
    [404, 'not_found', /HTTP 404 \(not_found\)\. Check .*project-scoped token/],
    [403, 'forbidden', /HTTP 403 \(forbidden\)\. Check .*project-scoped token/],
    [401, 'unauthorized', /HTTP 401 \(unauthorized\)\. Check /],
    [503, 'billing_data_unavailable', /HTTP 503 \(billing_data_unavailable\)$/],
  ])('names a %i with its code, and stores nothing', async (status, code, message) => {
    const fetcher = routed(listing(), () => Response.json({ error: { code, message: 'test-token private detail' } }, { status }))
    const error = await refreshVercelSnapshot(NOW, fetcher).catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(message)
    expect((error as Error).message).not.toMatch(/test-token|private detail/)
    expect(db.writes).toEqual([])
  })
})

describe('loadVercelMeter', () => {
  it('is not configured without a token, and calls nothing', async () => {
    vi.stubEnv('VERCEL_BILLING_TOKEN', '')
    const fetcher = answering('')
    expect(await loadVercelMeter(NOW, fetcher)).toEqual({ state: 'notConfigured' })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('serves a snapshot under a day old without fetching', async () => {
    db.stored = stored('2026-12-16T03:00:00Z')
    const fetcher = answering('')
    expect(await loadVercelMeter(NOW, fetcher)).toMatchObject({ state: 'live', snapshot: { includedUsedUsd: 1.5 } })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('refreshes one over a day old', async () => {
    db.stored = stored('2026-12-14T03:00:00Z')
    expect(await loadVercelMeter(NOW, answering(jsonl(row(4))))).toMatchObject({ state: 'live', snapshot: { includedUsedUsd: 4 } })
  })
  it('keeps the older snapshot of the same cycle when Vercel fails', async () => {
    db.stored = stored('2026-12-14T03:00:00Z')
    expect(await loadVercelMeter(NOW, answering('', 503))).toMatchObject({ state: 'live', snapshot: { fetchedAt: '2026-12-14T03:00:00Z' } })
    expect(db.writes).toEqual([{ lastAttemptAt: NOW.getTime() }])
  })
  it('is unreachable when Vercel fails and only a finished cycle is stored', async () => {
    db.stored = stored('2026-12-01T03:00:00Z', '2026-12-05T08:00:00Z')
    expect(await loadVercelMeter(NOW, answering('', 401))).toEqual({ state: 'unreachable' })
  })
  it('is unreachable, so the page shows the plan fee, when the export answers 404', async () => {
    expect(await loadVercelMeter(NOW, answering(JSON.stringify({ error: { code: 'not_found' } }), 404))).toEqual({ state: 'unreachable' })
    expect(db.writes).toEqual([{ lastAttemptAt: NOW.getTime() }])
  })
  it('does not retry on every page load after a failure', async () => {
    db.stored = { lastAttemptAt: NOW.getTime() - 60_000 }
    const fetcher = answering(jsonl(row(4)))
    expect(await loadVercelMeter(NOW, fetcher)).toEqual({ state: 'unreachable' })
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('withVercelMeter', () => {
  const base = { month: '2026-12', months: ['2026-12'], projectId: 'landly-be752', counters: emptyCounters(), now: NOW, fx: { usdToIls: 3.5, updatedAt: null, source: 'default' as const, stale: false, verifiedAt: '2026-10' } }
  const live: VercelMeter = { state: 'live', snapshot: { ...stored(NOW.toISOString()), includedUsedUsd: 20, overageUsd: 10 } }

  it('adds live overage to the Vercel Pro row, the fixed subtotal and the grand total', () => {
    const before = buildUsageReport(base)
    const after = withVercelMeter(before, live, NOW)
    expect(after.fixed.lines.find((l) => l.id === 'vercelPro')!.netIls).toBeCloseTo(105, 6)
    expect(after.fixed.netIls - before.fixed.netIls).toBeCloseTo(35, 6)
    expect(after.outlay.total.netIls - before.outlay.total.netIls).toBeCloseTo(35, 6)
    expect(after.outlay.metered).toEqual(before.outlay.metered)
  })
  it('adds nothing when the meter is off or unreachable', () => {
    for (const state of ['notConfigured', 'unreachable'] as const) expect(withVercelMeter(buildUsageReport(base), { state }, NOW).outlay).toEqual(buildUsageReport(base).outlay)
  })
  it('adds nothing for a subscription that is switched off', () => {
    const report = buildUsageReport({ ...base, subscriptions: [{ id: 'vercelPro', label: 'Vercel Pro', amount: 20, currency: 'USD', active: false }] })
    expect(withVercelMeter(report, live, NOW).outlay).toEqual(report.outlay)
  })
  it('leaves a past month alone', () => {
    const past = buildUsageReport({ ...base, month: '2026-11' })
    expect(withVercelMeter(past, live, NOW)).toBe(past)
  })
})

describe('edited Resend and Tranzila prices', () => {
  const base = { month: '2026-12', months: ['2026-12'], projectId: 'landly-be752', counters: emptyCounters(), now: NOW, fx: { usdToIls: 3.5, updatedAt: null, source: 'default' as const, stale: false, verifiedAt: '2026-10' } }
  const vercel = { id: 'vercelPro', label: 'Vercel Pro', amount: 20, currency: 'USD' as const, active: true }
  const line = (id: string, extra: { id: string; label: string; amount: number; currency: 'USD' | 'ILS'; active: boolean }[]) => buildUsageReport({ ...base, subscriptions: [vercel, ...extra] }).fixed.lines.filter((l) => l.id === id)

  it('keeps the built-in defaults until a price is saved', () => {
    expect(line('resend', [])[0]).toMatchObject({ netIls: 0, status: 'free', plan: { amount: 0, currency: 'USD', stored: false } })
    expect(line('tranzila', [])[0]).toMatchObject({ netIls: 245.9, monthlyIls: 245.9, plan: { amount: 245.9, currency: 'ILS', stored: false } })
  })
  it('bills a saved Resend plan at the live rate, as the one Resend row', () => {
    const rows = line('resend', [{ id: 'resend', label: 'Resend', amount: 20, currency: 'USD', active: true }])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'resend', status: 'billed', netIls: 70, plan: { stored: true } })
  })
  it('replaces the Tranzila monthly fee with the saved one, or zero when switched off', () => {
    expect(line('tranzila', [{ id: 'tranzila', label: 'Tranzila', amount: 199, currency: 'ILS', active: true }])[0]).toMatchObject({ kind: 'tranzila', netIls: 199, monthlyIls: 199 })
    expect(line('tranzila', [{ id: 'tranzila', label: 'Tranzila', amount: 199, currency: 'ILS', active: false }])[0]).toMatchObject({ netIls: 0, monthlyIls: 0 })
  })
  it('leaves the one-time setup fee and the months before the contract alone', () => {
    const saved = [vercel, { id: 'tranzila', label: 'Tranzila', amount: 199, currency: 'ILS' as const, active: true }]
    expect(buildUsageReport({ ...base, month: '2026-11', subscriptions: saved }).fixed.lines.find((l) => l.id === 'tranzila')).toMatchObject({ netIls: 549, monthlyIls: 199, setupIls: 350 })
    expect(buildUsageReport({ ...base, month: '2026-10', subscriptions: saved }).fixed.lines.find((l) => l.id === 'tranzila')).toMatchObject({ netIls: 0, monthlyIls: 0 })
  })
})

describe('GET /api/cron/vercel-usage', () => {
  const call = (token?: string) => GET(new Request('https://www.golandly.com/api/cron/vercel-usage', { headers: token ? { authorization: `Bearer ${token}` } : {} }))

  it('is scheduled once a day at 03:00 UTC', () => {
    const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }).crons.filter((c) => c.path === '/api/cron/vercel-usage')
    expect(crons).toEqual([{ path: '/api/cron/vercel-usage', schedule: '0 3 * * *' }])
  })
  it('fails closed with 503 while CRON_SECRET is unset', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await call('anything')).status).toBe(503)
  })
  it.each([undefined, 'wrong'])('answers 401 to %s', async (token) => {
    vi.stubEnv('CRON_SECRET', 'cron-secret')
    expect((await call(token)).status).toBe(401)
  })
  it('skips quietly without a billing token', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret')
    vi.stubEnv('VERCEL_BILLING_TOKEN', '')
    expect(await (await call('cron-secret')).json()).toEqual({ ok: true, skipped: 'not-configured' })
  })
  it('answers 502 without leaking the token when Vercel fails', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-secret')
    vi.stubGlobal('fetch', answering('', 500))
    const res = await call('cron-secret')
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain('test-token')
  })
})
