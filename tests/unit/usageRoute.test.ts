import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextResponse } from 'next/server'

// GET /api/admin/usage: one month of this deployment's own counters,
// read through getAdminDb() and priced.

const mocks = vi.hoisted(() => ({
  authError: null as Response | null,
  projectId: 'landly-be752',
  data: undefined as Record<string, unknown> | undefined,
  fail: false,
  docIds: [] as string[],
  monthIds: ['2026-10', '2026-09', 'notes'],
  listData: {} as Record<string, unknown>,
  shards: {} as Record<string, Record<string, unknown>>,
}))
vi.mock('@/lib/admin/adminAuth', () => ({ requireAdminAuth: () => mocks.authError }))
vi.mock('@/lib/firebase/admin', () => ({
  getAdminProjectId: () => mocks.projectId,
  getAdminDb: () => ({
    // The month is its legacy document plus its write shards, read together (lib/usage/loadUsageReport.server.ts). Only the month's own document holds data here.
    getAll: async (...refs: { path: string }[]) => {
      if (mocks.fail) throw new Error('UNAVAILABLE')
      return refs.map((ref) => {
        mocks.docIds.push(ref.path)
        const shard = mocks.shards[ref.path]
        const own = !/_\d$/.test(ref.path)
        const data = own ? mocks.data : shard
        return { exists: data !== undefined, data: () => data }
      })
    },
    collection: (name: string) => ({
      doc: (id: string) => ({
        path: `${name}/${id}`,
        set: async () => undefined,
      }),
      select: () => ({ get: async () => ({ docs: mocks.monthIds.map((id) => ({ id, data: () => mocks.listData[id] })) }) }),
    }),
  }),
}))

vi.mock('@/lib/usage/exchangeRate.server', () => ({
  getUsdIlsRate: async () => ({ usdToIls: 3.7, updatedAt: null, source: 'default', stale: false, verifiedAt: '2026-10' }),
}))

import { GET } from '@/app/api/admin/usage/route'
import { reportLines, type UsageReport } from '@/lib/usage/usageReport'

const call = (query = '') => GET(new Request(`https://www.golandly.com/api/admin/usage${query}`))
const report = async (query = '') => (await (await call(query)).json()) as UsageReport

beforeEach(() => {
  mocks.authError = null
  mocks.projectId = 'landly-be752'
  mocks.data = { projectId: 'landly-be752', gateway019: { smsOtpSent: 20, whatsappOtpSent: 10 }, google: { translation: { chars: 1200 } } }
  mocks.fail = false
  mocks.docIds = []
  mocks.listData = {}
  mocks.shards = {}
  mocks.monthIds = ['2026-10', '2026-09', 'notes']
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GET /api/admin/usage', () => {
  it('needs the admin session', async () => {
    mocks.authError = NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    expect((await call()).status).toBe(401)
    expect(mocks.docIds).toEqual([])
  })

  it('reads the current UTC month by default, from this project', async () => {
    const r = await report()
    const month = new Date().toISOString().slice(0, 7)
    expect(r.month).toBe(month)
    expect(mocks.docIds).toEqual([`apiUsageStats/${month}`, ...Array.from({ length: 10 }, (_, i) => `apiUsageStats/${month}_${i}`)])
    expect(r).toMatchObject({ projectId: 'landly-be752', environment: 'prod' })
  })

  it('prices the month asked for', async () => {
    const r = await report('?month=2026-10')
    expect(mocks.docIds[0]).toBe('apiUsageStats/2026-10')
    expect(mocks.docIds).toHaveLength(11)
    expect(r.totals.otpSent).toBe(30)
    expect(r.totals.netIls).toBeCloseTo(15 * 0.02 + 10 * 0.075, 6) // the first 5 SMS are 019's free bonus credits
    expect(r.groups.map((g) => g.vendor)).toEqual(['google', 'gateway019', 'meta', 'resend'])
    expect(reportLines(r).find((l) => l.skuId === 'translation')!.used).toBe(1200)
  })

  it('adds the write shards to the month\'s own (legacy) document', async () => {
    mocks.shards = {
      'apiUsageStats/2026-10_3': { projectId: 'landly-be752', gateway019: { smsOtpSent: 5 }, daily: { '12': { gateway019: { smsOtpSent: 5 } } } },
      'apiUsageStats/2026-10_7': { projectId: 'landly-be752', gateway019: { smsOtpSent: 2, whatsappOtpSent: 1 } },
    }
    const r = await report('?month=2026-10')
    // 20 SMS + 10 WhatsApp from the legacy document, + 7 SMS + 1 WhatsApp from the shards.
    expect(r.totals.otpSent).toBe(38)
  })

  it('counts shard documents of a month in the lifetime quota and the month list, not as months of their own', async () => {
    mocks.monthIds = ['2026-10', '2026-10_2', '2026-10_9', '2026-09_0', 'quota019']
    mocks.listData = {
      '2026-10': { projectId: 'landly-be752', gateway019: { smsOtpSent: 100 } },
      '2026-10_2': { projectId: 'landly-be752', gateway019: { smsOtpSent: 11, whatsappOtpSent: 4 } },
      '2026-10_9': { projectId: 'landly-be752', gateway019: { smsOtpSent: 9 } },
      '2026-09_0': { projectId: 'landly-be752', gateway019: { smsOtpSent: 999 } },
    }
    const r = await report('?month=2026-10')
    expect(r.months).toEqual(expect.arrayContaining(['2026-10', '2026-09']))
    expect(r.months.filter((m) => m.includes('_'))).toEqual([])
    expect(r.months.filter((m) => m === '2026-10')).toHaveLength(1)
    // 2026-09 is before the counters began (COUNTERS_SINCE), so only October counts: 100 + 11 + 9.
    expect(r.quota.sms.sent).toBe(120)
    expect(r.quota.whatsapp.sent).toBe(4)
  })

  it('labels a DEV deployment’s own counters as DEV', async () => {
    mocks.projectId = 'landly-dev'
    mocks.data = { projectId: 'landly-dev', gateway019: { simulated: 4 } }
    const r = await report('?month=2026-10')
    expect(r).toMatchObject({ projectId: 'landly-dev', environment: 'dev' })
    expect(reportLines(r).find((l) => l.skuId === 'sim019')!.used).toBe(4)
    expect(r.totals.netIls).toBe(0)
  })

  it('answers zeros for a month with no counters', async () => {
    mocks.data = undefined
    const r = await report('?month=2026-01')
    expect(r.totals).toMatchObject({ netIls: 0, grossIls: 0, otpSent: 0, freeCoveragePct: 100 })
  })

  it('lists the months with counters, ignoring other documents', async () => {
    expect((await report('?month=2026-10')).months).toEqual(expect.arrayContaining(['2026-10', '2026-09']))
    expect((await report('?month=2026-10')).months).not.toContain('notes')
  })

  it.each(['?month=2026-13', '?month=oct', '?month='])('refuses %s', async (query) => {
    expect((await call(query)).status).toBe(400)
  })

  it('refuses counters that name another project', async () => {
    mocks.data = { projectId: 'landly-dev' }
    const res = await call('?month=2026-10')
    expect(res.status).toBe(409)
  })

  it('says unavailable when Firestore fails, without details', async () => {
    mocks.fail = true
    const res = await call()
    expect(res.status).toBe(502)
    expect(JSON.stringify(await res.json())).not.toContain('UNAVAILABLE')
  })

  it('reports the 019 package quota against lifetime sends, whichever month is shown', async () => {
    mocks.monthIds = ['2026-11', '2026-10', '2026-09', 'quota019', 'notes']
    mocks.listData = {
      '2026-11': { projectId: 'landly-be752', gateway019: { smsOtpSent: 112, whatsappOtpSent: 17 } },
      '2026-10': { projectId: 'landly-be752', gateway019: { smsOtpSent: 300, whatsappOtpSent: 20 } },
      '2026-09': { projectId: 'landly-be752', gateway019: { smsOtpSent: 900, whatsappOtpSent: 900 } },
      quota019: { projectId: 'landly-be752', smsQuota: 2000 },
      notes: { gateway019: { smsOtpSent: 999 } },
    }
    for (const query of ['', '?month=2026-10']) {
      const r = await report(query)
      expect(r.quota.sms).toMatchObject({ sent: 412, quota: 2000, remaining: 1588 })
      expect(r.quota.whatsapp).toMatchObject({ sent: 37, quota: 1000, remaining: 963 })
      expect(r.months).not.toContain('quota019')
    }
  })

  it('defaults to 1,005 SMS and 1,000 WhatsApp, with the history still counted, when no quota document exists', async () => {
    mocks.monthIds = ['2026-10']
    mocks.listData = { '2026-10': { projectId: 'landly-be752', gateway019: { smsOtpSent: 20, whatsappOtpSent: 10 } } }
    const r = await report()
    expect(r.quota.sms).toMatchObject({ sent: 20, quota: 1005 })
    expect(r.quota.whatsapp).toMatchObject({ sent: 10, quota: 1000 })
  })

  it('leaves another project\'s documents out of the totals and the quota', async () => {
    mocks.monthIds = ['2026-10', 'quota019']
    mocks.listData = {
      '2026-10': { projectId: 'landly-dev', gateway019: { smsOtpSent: 500, whatsappOtpSent: 500 } },
      quota019: { projectId: 'landly-dev', smsQuota: 9000 },
    }
    const r = await report()
    expect(r.quota.sms).toMatchObject({ sent: 0, quota: 1005 })
  })
})
