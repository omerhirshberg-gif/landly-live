import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  limit: vi.fn(),
  revalidateTag: vi.fn(),
  docs: [] as { id: string; data: () => Record<string, unknown> }[],
  missing: [] as string[],
  stock: {} as Record<string, number>,
  display: true,
  comingSoon: false,
}))
vi.mock('server-only', () => ({}))
// unstable_cache needs a Next request context; here it just runs the function.
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: mocks.revalidateTag, revalidatePath: vi.fn() }))
vi.mock('@/lib/firebase/admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => ({ id, name, get: async () => ({ data: () => (name === 'system_config' ? { raayonitDisplay: mocks.display, raayonitComingSoon: mocks.comingSoon } : undefined) }) }), orderBy: () => ({ limit: (n: number) => { mocks.limit(n); const page = { startAfter: () => page, get: async () => ({ size: mocks.docs.length, docs: mocks.docs }) }; return page } }) }),
    // Pools hold stock and businesses exist, unless a test says otherwise.
    getAll: async (...refs: { id: string; name: string }[]) => refs.map((r) => ({ id: r.id, exists: r.name === 'inventoryProducts' ? false : !mocks.missing.includes(r.id), data: () => (r.name === 'couponPools' ? { remainingCount: mocks.stock[r.id] ?? 5 } : {}) })),
  }),
}))

const stamp = (ms: number) => ({ toDate: () => new Date(ms) })
const doc = (id: string, data: Record<string, unknown> = {}) => ({ id, data: () => ({ title: id, ...data }) })
const get = (headers: Record<string, string> = {}) => new Request('https://landly.test/api/public/offers', { headers })

beforeEach(() => {
  vi.resetModules()
  // A live gateway, unless a test says otherwise: with none, every offer is flagged comingSoon.
  vi.stubEnv('TRANZILA_TERMINAL', 'test_terminal')
  mocks.limit.mockClear()
  mocks.revalidateTag.mockClear()
  mocks.docs = []
  mocks.missing = []
  mocks.stock = {}
  mocks.display = true
  mocks.comingSoon = false
})

describe('GET /api/public/offers', () => {
  it('reads the offers in pages of 500 with the Admin SDK and returns them cacheable for the CDN', async () => {
    mocks.docs = [doc('a', { createdAt: stamp(1000) }), doc('b')]
    const { GET } = await import('@/app/api/public/offers/route')
    const res = await GET(get())
    expect(mocks.limit).toHaveBeenCalledWith(500)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, s-maxage=60, stale-while-revalidate=300')
    const body = await res.json()
    expect(body.offers.map((o: { id: string }) => o.id)).toEqual(['a', 'b'])
    // Dates travel as ISO strings.
    expect(body.offers[0].createdAt).toBe(new Date(1000).toISOString())
  })

  it('leaves out expired offers so they are never sent', async () => {
    mocks.docs = [doc('live', { expiryDate: stamp(Date.now() + 86_400_000) }), doc('old', { expiryDate: stamp(Date.now() - 86_400_000) })]
    const { GET } = await import('@/app/api/public/offers/route')
    expect((await (await GET(get())).json()).offers.map((o: { id: string }) => o.id)).toEqual(['live'])
  })

  it('lists only what is on sale: no drafts, no empty stock, no missing business, and only the values still in stock', async () => {
    mocks.stock = { p100: 3, p150: 0 }
    mocks.missing = ['gone']
    const variants = [{ faceValueAgorot: 10000, priceAgorot: 8900, poolId: 'p100' }, { faceValueAgorot: 15000, priceAgorot: 12900, poolId: 'p150' }]
    mocks.docs = [
      doc('draft', { published: false }),
      doc('brand', { fulfillmentType: 'raayonit_pool', perkScope: 'multi_chain', poolId: 'p100', variants, offerPrice: 89, originalPrice: 100 }),
      doc('empty', { fulfillmentType: 'raayonit_pool', poolId: 'p150', variants: [variants[1]] }),
      doc('orphan', { fulfillmentType: 'direct_merchant', businessId: 'gone' }),
      doc('shop', { fulfillmentType: 'direct_merchant', businessId: 'b1' }),
    ]
    const { GET } = await import('@/app/api/public/offers/route')
    const offers = (await (await GET(get())).json()).offers
    expect(offers.map((o: { id: string }) => o.id)).toEqual(['brand', 'shop'])
    expect(offers[0].variants).toHaveLength(1)
    expect(offers[0]).toMatchObject({ offerPrice: 89, originalPrice: 100 })
  })

  it('launch-pending mode lists every Raayonit card with no codes, flags it comingSoon, and leaves other offers alone', async () => {
    mocks.comingSoon = true
    mocks.stock = { p100: 0, p150: 0 }
    const variants = [{ faceValueAgorot: 10000, priceAgorot: 8900, poolId: 'p100' }, { faceValueAgorot: 15000, priceAgorot: 12900, poolId: 'p150' }]
    mocks.docs = [
      doc('general', { fulfillmentType: 'raayonit_pool', perkScope: 'multi_chain', poolId: 'p100', variants }),
      doc('chain', { fulfillmentType: 'raayonit_pool', perkScope: 'single_chain', poolId: 'p100', variants, brandName: 'Cafe' }),
      doc('draft', { fulfillmentType: 'raayonit_pool', perkScope: 'single_chain', poolId: 'p100', variants, published: false }),
      doc('shop', { fulfillmentType: 'direct_merchant', businessId: 'b1' }),
    ]
    vi.resetModules()
    const { GET } = await import('@/app/api/public/offers/route')
    const offers = (await (await GET(get())).json()).offers
    expect(offers.map((o: { id: string }) => o.id)).toEqual(['general', 'chain', 'shop'])
    expect(offers[0]).toMatchObject({ comingSoon: true })
    expect(offers[0].variants).toHaveLength(2)
    expect(offers[0].brandIndex?.map((b: { offerId: string }) => b.offerId)).toEqual(['chain'])
    expect(offers[1]).toMatchObject({ comingSoon: true })
    expect(offers[2]).not.toHaveProperty('comingSoon')
  })

  it('with launch-pending mode off, an empty stock stays hidden and nothing is flagged', async () => {
    mocks.stock = { p100: 0 }
    mocks.docs = [doc('general', { fulfillmentType: 'raayonit_pool', perkScope: 'multi_chain', poolId: 'p100', variants: [{ faceValueAgorot: 10000, priceAgorot: 8900, poolId: 'p100' }] })]
    const { GET } = await import('@/app/api/public/offers/route')
    expect((await (await GET(get())).json()).offers).toEqual([])
  })

  it('carries no member data: every field is one the public offer page already shows', async () => {
    mocks.docs = [doc('a', { poolId: 'p1', businessId: 'b1', secretNote: 'x' })]
    const { GET } = await import('@/app/api/public/offers/route')
    const offer = (await (await GET(get())).json()).offers[0]
    expect(offer).not.toHaveProperty('secretNote')
  })

  it('answers an allowed origin with CORS (Expo web) and Vary: Origin, and a stranger without', async () => {
    const { GET, OPTIONS } = await import('@/app/api/public/offers/route')
    const ok = await GET(get({ origin: 'http://localhost:8081' }))
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:8081')
    expect(ok.headers.get('Vary')).toBe('Origin')
    const stranger = await GET(get({ origin: 'https://evil.example' }))
    expect(stranger.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(OPTIONS(get({ origin: 'http://localhost:8081' })).status).toBe(204)
  })

  it('with no live payment gateway every offer stays listed but is flagged comingSoon', async () => {
    vi.stubEnv('TRANZILA_TERMINAL', '')
    mocks.docs = [doc('shop'), doc('brand')]
    const { GET } = await import('@/app/api/public/offers/route')
    const offers = (await (await GET(get())).json()).offers as { id: string; comingSoon?: boolean }[]
    expect(offers.map((o) => o.id)).toEqual(['shop', 'brand'])
    expect(offers.every((o) => o.comingSoon === true)).toBe(true)
  })

  it('fails with 503 and no-store, so a failure is never cached', async () => {
    vi.doMock('@/lib/firebase/admin', () => ({ getAdminDb: () => { throw new Error('no credentials') } }))
    const { GET } = await import('@/app/api/public/offers/route')
    const res = await GET(get())
    expect(res.status).toBe(503)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    vi.doUnmock('@/lib/firebase/admin')
  })
})

describe('on-demand revalidation', () => {
  it('every admin write that refreshes the guest home also marks the cached offers stale (served while one recompute runs)', async () => {
    const { revalidateGuestHome } = await import('@/lib/admin/revalidateHome')
    revalidateGuestHome()
    expect(mocks.revalidateTag).toHaveBeenCalledWith('public-offers', 'max')
  })

  it('never throws when there is no Next cache to drop', async () => {
    mocks.revalidateTag.mockImplementation(() => { throw new Error('static generation store missing') })
    const { revalidatePublicOffers } = await import('@/lib/firebase/offersCache.server')
    expect(() => revalidatePublicOffers()).not.toThrow()
  })
})
