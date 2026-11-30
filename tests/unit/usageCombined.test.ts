import { describe, expect, it, vi } from 'vitest'
import { en } from '@/lib/admin/translations/en'
import { he } from '@/lib/admin/translations/he'
import { buildCostsCsv, buildMonthlyCostsEmail, costRows } from '@/lib/usage/monthlyCostsEmail'
import { tranzilaMonthIls } from '@/lib/usage/pricing'
import { buildUnifiedReport, parseUsageSource, reportLines, sumCounters, type UsageScope, type UsageSource, type UsageSide, type SourceState } from '@/lib/usage/usageReport'
import { emptyCounters, type UsageCounters } from '@/lib/usage/usageTypes'
import type { FxInfo } from '@/lib/usage/usageReport'

// DEV + PROD share the Google Cloud, 019 and Meta accounts: the combined view adds the raw units first and prices them once.

vi.mock('@/lib/firebase/admin', () => ({ getAdminProjectId: () => 'landly-be752', getAdminDb: () => ({}) }))

const fx: FxInfo = { usdToIls: 3.2, updatedAt: '2026-11-16T05:00:00.000Z', source: 'boi', stale: false, verifiedAt: '2026-11' }
const NOW = new Date('2026-12-02T09:00:00Z')

const counters = (edit: (c: UsageCounters) => void): UsageCounters => {
  const c = emptyCounters()
  edit(c)
  return c
}
const source = (projectId: string, c: UsageCounters, extra: Partial<UsageSource> = {}): UsageSource => ({
  projectId,
  month: '2026-11',
  months: ['2026-11'],
  counters: c,
  lifetime: { sms: 0, whatsapp: 0 },
  lifetimeBefore: { sms: 0, whatsapp: 0 },
  quota: {},
  tranzila: { configured: false, transactions: 0, volumeIls: 0, unavailable: false },
  subscriptions: [{ id: 'vercelPro', label: 'Vercel Pro', amount: 20, currency: 'USD', active: true }],
  ...extra,
})
const live: Record<UsageSide, SourceState> = { prod: { status: 'local', projectId: 'landly-be752' }, dev: { status: 'peer', projectId: 'landly-dev' } }

function build(scope: UsageScope, prod: UsageSource | null, dev: UsageSource | null, sources = live, month = '2026-11') {
  return buildUnifiedReport({ month, scope, own: 'prod', environment: 'prod', sides: { prod, dev }, sources, fx, now: NOW })
}
const line = (r: ReturnType<typeof build>, id: string) => reportLines(r).find((l) => l.skuId === id)!

const prod = source('landly-be752', counters((c) => { c.google.translation.chars = 300_000; c.google.places.autocompleteRequests = 6_000; c.gateway019.smsOtpSent = 40 }))
const dev = source('landly-dev', counters((c) => { c.google.translation.chars = 300_000; c.google.places.autocompleteRequests = 6_000; c.gateway019.smsOtpSent = 10 }))

describe('combined units against the shared free tiers', () => {
  it('adds the units before pricing: 300k + 300k translated characters bill 100k once', () => {
    const r = build('combined', prod, dev)
    const t = line(r, 'translation')
    expect(t.used).toBe(600_000)
    expect(t.billable).toBe(100_000)
    // 100,000 x $0.00002 x 3.2
    expect(t.netIls).toBeCloseTo(6.4, 6)
    expect(line(r, 'placesAutocomplete').used).toBe(12_000)
    expect(line(r, 'placesAutocomplete').billable).toBe(2_000)
    expect(line(r, 'sms019Otp').used).toBe(50)
  })

  it('prices one environment on its own free tiers, so the tabs do not add up to the combined total', () => {
    const p = build('prod', prod, dev)
    const d = build('dev', prod, dev)
    const c = build('combined', prod, dev)
    expect(line(p, 'translation').billable).toBe(0)
    expect(line(d, 'translation').billable).toBe(0)
    expect(line(p, 'translation').used).toBe(300_000)
    expect(p.totals.netIls + d.totals.netIls).toBeLessThan(c.totals.netIls)
    expect(p.scope).toBe('prod')
    expect(p.projectId).toBe('landly-be752')
    expect(c.projectId).toBe('landly-be752 + landly-dev')
  })

  it('splits every combined row by environment, and not the standalone ones', () => {
    const c = build('combined', prod, dev)
    expect(line(c, 'translation').byEnv).toEqual({ prod: 300_000, dev: 300_000 })
    expect(line(c, 'sms019Otp').byEnv).toEqual({ prod: 40, dev: 10 })
    expect(line(build('prod', prod, dev), 'translation').byEnv).toBeUndefined()
  })

  it('sums every counter, nested ones included', () => {
    const sum = sumCounters([prod.counters, dev.counters, emptyCounters()])
    expect(sum.google.translation.chars).toBe(600_000)
    expect(sum.google.places.autocompleteRequests).toBe(12_000)
    expect(sum.gateway019.smsOtpSent).toBe(50)
    expect(prod.counters.google.translation.chars).toBe(300_000)
  })
})

describe('fixed plans are counted once', () => {
  it('Vercel Pro appears once in the combined view and costs $20 once, although both projects store it', () => {
    const r = build('combined', prod, dev)
    const pro = r.fixed.lines.filter((l) => l.id === 'vercelPro')
    expect(pro).toHaveLength(1)
    expect(pro[0]!.netIls).toBeCloseTo(64, 6)
  })

  it("takes PROD's plan list, not DEV's", () => {
    const devOwn = source('landly-dev', dev.counters, { subscriptions: [{ id: 'vercelPro', label: 'Vercel Pro', amount: 99, currency: 'USD', active: true }] })
    expect(build('combined', prod, devOwn).fixed.lines.find((l) => l.id === 'vercelPro')!.netIls).toBeCloseTo(64, 6)
  })

  it('the development view carries no fixed plans and no Tranzila fees', () => {
    const r = build('dev', prod, dev)
    expect(r.fixed.lines.filter((l) => l.kind === 'subscription')).toHaveLength(0)
    expect(r.fixed.lines.find((l) => l.id === 'tranzila')!.netIls).toBe(0)
    expect(r.outlay.fixed.netIls).toBe(0)
  })

  it('Tranzila: 245.90 a month from November 2026 plus the one-time 350 setup in November, and nothing before', () => {
    expect(tranzilaMonthIls('2026-10', 0, 0)).toBe(0)
    const nov = build('combined', prod, dev).fixed.lines.find((l) => l.id === 'tranzila')!
    expect([nov.monthlyIls, nov.setupIls]).toEqual([245.9, 350])
    expect(nov.netIls).toBeCloseTo(595.9, 6)
    const dec = build('combined', { ...prod, month: '2026-12' }, dev, live, '2026-12').fixed.lines.find((l) => l.id === 'tranzila')!
    expect([dec.monthlyIls, dec.setupIls, dec.netIls]).toEqual([245.9, 0, 245.9])
    const oct = build('combined', prod, dev, live, '2026-10').fixed.lines.find((l) => l.id === 'tranzila')!
    expect(oct.netIls).toBe(0)
    expect(build('combined', prod, dev).outlay.fixed.netIls).toBeCloseTo(64 + 595.9, 6)
  })

  it('adds the payments of both environments to the volume fee base', () => {
    const withPayments = (n: number) => source('x', emptyCounters(), { tranzila: { configured: true, transactions: n, volumeIls: n * 100, unavailable: false } })
    const r = build('combined', withPayments(3), withPayments(2))
    const t = r.fixed.lines.find((l) => l.id === 'tranzila')!
    expect([t.transactions, t.volumeIls]).toEqual([5, 500])
  })
})

describe('019 package quota', () => {
  it("measures both environments' lifetime sends against PROD's one purchase", () => {
    const r = build('combined', source('landly-be752', emptyCounters(), { lifetime: { sms: 700, whatsapp: 10 }, quota: { sms: 2005 } }), source('landly-dev', emptyCounters(), { lifetime: { sms: 100, whatsapp: 5 }, quota: { sms: 1005 } }))
    expect(r.quota.sms).toMatchObject({ sent: 800, quota: 2005 })
    expect(r.quota.whatsapp.sent).toBe(15)
  })
})

describe('degraded mode', () => {
  const down: Record<UsageSide, SourceState> = { prod: { status: 'local', projectId: 'landly-be752' }, dev: { status: 'unavailable', projectId: null } }
  it('shows the local numbers with a status when the other side is missing', () => {
    const r = build('combined', prod, null, down)
    expect(line(r, 'translation').used).toBe(300_000)
    expect(line(r, 'translation').byEnv).toEqual({ prod: 300_000, dev: null })
    expect(r.sources.dev.status).toBe('unavailable')
    expect(r.projectId).toBe('landly-be752')
  })
  it('a view of the missing side is empty, never the other side shown as its own', () => {
    const r = build('dev', prod, null, down)
    expect(line(r, 'translation').used).toBe(0)
    expect(r.projectId).not.toBe('landly-dev')
  })
})

describe('parseUsageSource', () => {
  it('cleans an untrusted answer and refuses nonsense', () => {
    expect(parseUsageSource(null)).toBeNull()
    expect(parseUsageSource({ projectId: 'x', month: 'nope' })).toBeNull()
    const ok = parseUsageSource({ projectId: 'landly-dev', month: '2026-11', months: ['2026-11', 'zz'], counters: { google: { translation: { chars: 5, requests: -1 } } }, lifetime: { sms: 'x', whatsapp: 3 }, tranzila: { transactions: 2 } })!
    expect(ok.months).toEqual(['2026-11'])
    expect(ok.counters.google.translation).toEqual({ chars: 5, detectChars: 0, requests: 0 })
    expect(ok.lifetime).toEqual({ sms: 0, whatsapp: 3 })
    expect(ok.tranzila.configured).toBe(false)
    expect(ok.subscriptions.some((s) => s.id === 'vercelPro')).toBe(true)
  })
})

describe('email and CSV', () => {
  it('carries the PROD / DEV split of every row and the combined note', () => {
    const r = build('combined', prod, dev)
    const rows = costRows(r)
    expect(rows.find((x) => x.service === 'Cloud Translation')).toMatchObject({ used: 600_000, prodUsed: 300_000, devUsed: 300_000 })
    const email = buildMonthlyCostsEmail(r, 'en')
    expect(email.html).toContain('PROD: 300,000')
    expect(email.html).toContain('DEV: 300,000')
    expect(email.html).toContain('Combined PROD + DEV')
    expect(email.html).not.toContain('excluded, peer unavailable')
    expect(email.html).toContain('Monthly fee')
    const lines = buildCostsCsv(r).trimEnd().split('\r\n')
    expect(lines[0]!.endsWith(',PROD used,DEV used')).toBe(true)
    expect(lines.find((l) => l.includes('Cloud Translation'))!.endsWith(',3.2,6.40,7.68,13.44,billed,300000,300000') || lines.find((l) => l.includes('Cloud Translation'))!.endsWith(',300000,300000')).toBe(true)
  })

  it('says so prominently when a side could not be read, in English and Hebrew', () => {
    const r = build('combined', prod, null, { prod: live.prod, dev: { status: 'unavailable', projectId: null } })
    const en_ = buildMonthlyCostsEmail(r, 'en')
    expect(en_.html.replace(/<[^>]+>/g, '')).toContain('DEV excluded, peer unavailable')
    expect(en_.text).toContain('DEV excluded, peer unavailable')
    const he_ = buildMonthlyCostsEmail(r, 'he')
    expect(he_.html).toContain('לא נכלל')
    expect(buildCostsCsv(r).split('\r\n')[1]).toBeTruthy()
  })
})

describe('translations', () => {
  it('has every new key in both languages', () => {
    for (const key of Object.keys(en).filter((k) => /^usage\.(scope|source|split|manageOnProd|fixed\.tranzila(Monthly|Setup))/.test(k))) {
      expect(he[key as keyof typeof he], key).toBeTruthy()
    }
  })
})
