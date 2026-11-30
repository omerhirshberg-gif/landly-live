import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { comparable, mirrorChange, mirrorProblems, NEVER_READ, OFFER_CONTENT_FIELDS, OFFER_STATE_FIELDS, planOffer, SOURCE_READS, targetIdFor } from '@/lib/inventory/raayonitMirror'

// Pure and mock-only: no test here opens a Firebase connection, and nothing reads an env file.
const poolByFace = new Map([[10000, 'dev-pool-100'], [15000, 'dev-pool-150']])
const prodCard = {
  fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:123', brandName: 'ארומה', title: 'ארומה', branches: [{ name: 'a', address: 'הרצל 1', phone: '03', kosher: true }], category: 'Restaurants and Cafes',
  published: true, raayonitSyncPending: false, poolId: 'PROD-POOL', claimedCount: 99, totalQuantity: 500, expiryDate: Timestamp.fromMillis(1), isBestseller: true,
  originalPrice: 100, offerPrice: 90, variants: [{ faceValueAgorot: 10000, priceAgorot: 9000, poolId: 'PROD-POOL' }, { faceValueAgorot: 15000, priceAgorot: 13500, poolId: 'PROD-POOL-2' }],
  buyerEmail: 'someone@example.com', uid: 'u1', phone: '050', createdAt: Timestamp.fromMillis(5), translations: { en: { x: 1 } },
}
const ctx = { targetId: 'dev1', idMap: new Map<string, string>(), poolByFace }

describe('project guard', () => {
  it('only production -> landly-dev, and never the same project', () => {
    expect(mirrorProblems({ source: 'landly-be752', target: 'landly-dev' })).toEqual([])
    expect(mirrorProblems({ source: 'landly-dev', target: 'landly-dev' }).length).toBeGreaterThan(0)
    expect(mirrorProblems({ source: 'landly-be752', target: 'landly-be752' }).join(' ')).toMatch(/target must be landly-dev/)
    expect(mirrorProblems({ source: 'other', target: 'landly-dev' }).join(' ')).toMatch(/source must be landly-be752/)
    expect(mirrorProblems({})).toHaveLength(2)
  })
})

describe('card allowlist', () => {
  it('copies catalogue and state fields only: no PII, no stock counters, no foreign pool ids', () => {
    const r = planOffer(prodCard, null, ctx)
    if (!('plan' in r)) throw new Error('skipped')
    const keys = Object.keys(r.plan.set)
    for (const k of keys) expect([...OFFER_CONTENT_FIELDS, ...OFFER_STATE_FIELDS, 'variants', 'poolId', 'claimedCount', 'totalQuantity', 'expiryDate', 'isBestseller', 'createdAt']).toContain(k)
    for (const bad of ['buyerEmail', 'uid', 'phone']) expect(keys).not.toContain(bad)
    expect(JSON.stringify(r.plan.set)).not.toContain('PROD-POOL')
    expect(r.plan.set).toMatchObject({ poolId: 'dev-pool-100', claimedCount: 0, totalQuantity: null, expiryDate: null, isBestseller: false, published: true })
    expect(r.plan.set.variants).toEqual([{ faceValueAgorot: 10000, priceAgorot: 9000, poolId: 'dev-pool-100' }, { faceValueAgorot: 15000, priceAgorot: 13500, poolId: 'dev-pool-150' }])
    expect(r.plan.create).toBe(true)
  })
  it('keeps the target card\'s own pool, stock and counters, and writes only what differs', () => {
    const target = { ...prodCard, poolId: 'dev-pool-100', claimedCount: 3, totalQuantity: 10, published: false, raayonitSyncPending: true, pendingSince: Timestamp.fromMillis(9), variants: [{ faceValueAgorot: 10000, priceAgorot: 9000, poolId: 'dev-pool-100' }, { faceValueAgorot: 15000, priceAgorot: 13500, poolId: 'dev-pool-150' }] }
    const r = planOffer(prodCard, target, ctx)
    if (!('plan' in r)) throw new Error('skipped')
    expect(r.plan.create).toBe(false)
    expect(Object.keys(r.plan.set)).not.toContain('poolId')
    expect(Object.keys(r.plan.set)).not.toContain('claimedCount')
    expect(r.plan.changed.sort()).toEqual(['published', 'raayonitSyncPending', 'pendingSince'].sort())
    expect(r.plan.unset).toEqual(['pendingSince'])
  })
  it('mirrors an archive: state fields cross and the retired key points at the target card', () => {
    const archived = { ...prodCard, sourceKey: 'retired:PROD1', archivedSourceKey: 'raayonit:123', archivedReason: 'removed_from_raayonit_catalog', archivedAt: Timestamp.fromMillis(7), published: false }
    const r = planOffer(archived, { ...prodCard, poolId: 'dev-pool-100' }, ctx)
    if (!('plan' in r)) throw new Error('skipped')
    expect(r.plan.set).toMatchObject({ sourceKey: 'retired:dev1', archivedSourceKey: 'raayonit:123', archivedReason: 'removed_from_raayonit_catalog', published: false })
  })
  it('skips a new card when the target has no stock for its face value', () => {
    expect(planOffer(prodCard, null, { ...ctx, poolByFace: new Map() })).toEqual({ skip: expect.stringContaining('no landly-dev shared stock') })
  })
  it('finds the target card by source key, then by archived key, else keeps the production id', () => {
    const map = new Map([['raayonit:123', 'devA']])
    expect(targetIdFor({ sourceKey: 'raayonit:123' }, 'p1', map)).toBe('devA')
    expect(targetIdFor({ sourceKey: 'retired:p2', archivedSourceKey: 'raayonit:123' }, 'p2', map)).toBe('devA')
    expect(targetIdFor({ sourceKey: 'raayonit:999' }, 'p3', map)).toBe('p3')
  })
  it('compares timestamps by value', () => {
    expect(comparable({ a: Timestamp.fromMillis(5) })).toBe(comparable({ a: Timestamp.fromMillis(5) }))
    expect(comparable({ a: Timestamp.fromMillis(5) })).not.toBe(comparable({ a: Timestamp.fromMillis(6) }))
  })
})

describe('change log', () => {
  it('keeps the decision, drops who decided, and points offer ids at the target cards', () => {
    const out = mirrorChange({ kind: 'removed', status: 'approved', decidedBy: 'admin@prod.example', payload: { offerId: 'P1', sourceKey: 'raayonit:1' } }, new Map([['P1', 'D1']]))
    expect(out).toMatchObject({ status: 'approved', decidedBy: 'production-admin', payload: { offerId: 'D1', sourceKey: 'raayonit:1' } })
    expect(JSON.stringify(out)).not.toContain('admin@prod')
    expect(mirrorChange({ status: 'pending', decidedBy: null }, new Map()).decidedBy).toBeNull()
  })
})

describe('the script', () => {
  const src = readFileSync('scripts/mirror-raayonit-from-prod.mts', 'utf8')
  it('reads only the allowed collections from production, and writes nothing to it', () => {
    const reads = [...src.matchAll(/\bsrc\.(?:collection|doc)\('([^']+)'\)/g)].map((m) => m[1]!)
    expect(reads.length).toBeGreaterThan(0)
    for (const r of reads) expect(SOURCE_READS.map((x) => x.split('/')[0])).toContain(r)
    expect(src).not.toMatch(/\bsrc\.(?:batch|runTransaction|bulkWriter)\b/)
    expect(src).not.toMatch(/\bsrc\.(?:collection|doc)\([^)]*\)[^\n;]*\.(?:set|update|delete|create|add)\(/)
  })
  it('never touches users, orders, vouchers, pool codes or feature flags, and reads no env file', () => {
    for (const bad of NEVER_READ.filter((x) => x !== 'couponPools')) expect(src).not.toMatch(new RegExp(`collection\\('${bad}'\\)`))
    expect(src).not.toContain('feature_flags')
    expect(src).not.toMatch(/dotenv|loadEnv|readFileSync|\.env\.(local|production)/)
    // The one pool read is the TARGET's own shared stock, to point new cards at DEV pools.
    expect([...src.matchAll(/(\w+)\.collection\('couponPools'\)/g)].map((m) => m[1])).toEqual(['dst'])
  })
  it('is dry unless --live, and checks the projects first', () => {
    expect(src).toContain("includes('--live')")
    expect(src).toContain('mirrorProblems(')
    expect(src.indexOf('mirrorProblems(')).toBeLessThan(src.indexOf('getFirestore('))
    expect(src.indexOf("if (!live) {")).toBeLessThan(src.indexOf('await flush('))
  })
  it('has an npm script and a scheduled workflow that write to landly-dev only', () => {
    expect(readFileSync('package.json', 'utf8')).toContain('"sync:dev"')
    const wf = readFileSync('.github/workflows/mirror-raayonit-dev.yml', 'utf8')
    expect(wf).toContain('MIRROR_SOURCE_CREDENTIALS')
    expect(wf).toContain('MIRROR_TARGET_CREDENTIALS')
    expect(wf).toContain("cron: '40 1 * * *'")
    expect(wf).toContain("cron: '40 2 * * *'")
    expect(wf).not.toContain('.env.production')
  })
})
