import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The admin switch raayonitDisplay, as visitors meet it: the shared client store, the guest landing section, the /raayonit gate,
// the public flags endpoint, and the cache invalidation when the admin flips it.

const m = vi.hoisted(() => ({
  doc: undefined as unknown,
  docFails: false,
  confirmed: false,
  tags: [] as [string, unknown][],
  paths: [] as string[],
}))

vi.mock('next/cache', () => ({
  unstable_cache: <T,>(fn: T) => fn,
  revalidateTag: (tag: string, profile: unknown) => void m.tags.push([tag, profile]),
  revalidatePath: (path: string) => void m.paths.push(path),
}))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`)
  },
}))
vi.mock('@/lib/firebase/admin', () => ({
  getAdminProjectId: () => 'landly-dev',
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => {
          if (m.docFails) throw new Error('UNAVAILABLE')
          return { data: () => ({ raayonitDisplay: m.doc }) }
        },
        set: async (value: { raayonitDisplay: boolean }) => void (m.doc = value.raayonitDisplay),
      }),
    }),
  }),
}))
vi.mock('@/lib/admin/adminAuth', () => ({ requireAdminAuth: async () => null }))
vi.mock('@/lib/admin/auditLog', () => ({ writeAudit: async () => {} }))
vi.mock('@/components/layout/LegalBar', () => ({ default: () => null }))

beforeEach(() => {
  m.doc = undefined
  m.docFails = false
  m.confirmed = false
  m.tags = []
  m.paths = []
  vi.stubEnv('RAAYONIT_DISPLAY_ENABLED', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('client store: useRaayonitGate', () => {
  const fresh = async () => {
    vi.resetModules()
    return import('@/lib/flags/raayonitDisplayStore')
  }
  const answering = (raayonitDisplay: boolean) => (async () => Response.json({ raayonitDisplay })) as unknown as typeof fetch

  it('is pending until the first read ends, despite the optimistic default', async () => {
    const store = await fresh()
    expect(store.getRaayonitDisplay()).toBe(true)
    expect(store.getRaayonitGate()).toBe('pending')
  })
  it.each([
    [true, 'on'],
    [false, 'off'],
  ])('is %s -> %s once the server answers', async (value, gate) => {
    const store = await fresh()
    await store.loadRaayonitDisplay(answering(value))
    expect(store.getRaayonitGate()).toBe(gate)
  })
  it.each([
    ['the request throws', async () => { throw new Error('offline') }],
    ['the server answers 500', async () => new Response('', { status: 500 })],
  ])('opens with the default when %s, instead of waiting for ever', async (_name, impl) => {
    const store = await fresh()
    await store.loadRaayonitDisplay(impl as unknown as typeof fetch)
    expect(store.getRaayonitGate()).toBe('on')
  })
})

describe('guest landing: GuestSuperShowcase', () => {
  const render = async () => {
    vi.resetModules()
    vi.doMock('@/lib/flags/raayonitDisplayStore', () => ({ useRaayonitConfirmed: () => m.confirmed }))
    vi.doMock('@/lib/offers/useOffers', () => ({ useOffers: () => ({ offers: [{ id: 'flagship' }] }) }))
    vi.doMock('@/lib/home/categoryRails', () => ({ selectSuperVouchers: (offers: unknown[]) => offers }))
    vi.doMock('@/lib/offers/discoverTab', () => ({ isChain: () => false }))
    vi.doMock('@/lib/i18n/useLang', () => ({ useLang: () => ({ t: (key: string) => key }) }))
    vi.doMock('next/image', () => ({ default: () => 'LOGO' }))
    vi.doMock('@/components/discover/MultiChainShowcase', () => ({ default: () => 'SHOWCASE' }))
    vi.doMock('@/components/home/BrandLogoWall', () => ({ default: () => 'LOGO_WALL' }))
    vi.doMock('@/components/landing/GuestChainRail', () => ({ default: () => 'CHAIN_RAIL' }))
    const { default: GuestSuperShowcase } = await import('@/components/landing/GuestSuperShowcase')
    return renderToStaticMarkup(createElement(GuestSuperShowcase))
  }

  it('renders nothing while the switch is off (or not yet known), even with a flagship on sale', async () => {
    expect(await render()).toBe('')
  })
  it('renders the whole section once the server confirms it is on', async () => {
    m.confirmed = true
    const html = await render()
    for (const part of ['SHOWCASE', 'LOGO_WALL', 'CHAIN_RAIL', 'LOGO']) expect(html).toContain(part)
  })
})

describe('web route gate: app/raayonit/layout.tsx (covers /raayonit and /raayonit/card)', () => {
  const visit = async () => (await import('@/app/raayonit/layout')).default({ children: 'PAGE' })

  it('redirects home while the switch is off', async () => {
    m.doc = false
    await expect(visit()).rejects.toThrow('REDIRECT:/')
  })
  it.each([true, undefined])('serves the page when the stored value is %s', async (value) => {
    m.doc = value
    await expect(visit()).resolves.toBeTruthy()
  })
  it('the env var wins over the document', async () => {
    m.doc = true
    vi.stubEnv('RAAYONIT_DISPLAY_ENABLED', '0')
    await expect(visit()).rejects.toThrow('REDIRECT:/')
  })
  it('keeps the default (on) when Firestore cannot be read', async () => {
    m.docFails = true
    await expect(visit()).resolves.toBeTruthy()
  })
})

describe('GET /api/public/flags', () => {
  it.each([true, false])('answers %s and is never CDN-cached', async (value) => {
    m.doc = value
    const { GET } = await import('@/app/api/public/flags/route')
    const res = await GET(new Request('http://localhost:3000/api/public/flags'))
    expect(await res.json()).toEqual({ raayonitDisplay: value })
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})

describe('POST /api/admin/inventory/flags', () => {
  it.each([true, false])('expires the public caches when set to %s', async (value) => {
    const { POST } = await import('@/app/api/admin/inventory/flags/route')
    const res = await POST(new Request('http://localhost:3000/api/admin/inventory/flags', { method: 'POST', body: JSON.stringify({ raayonitDisplay: value }) }))
    expect(res.status).toBe(200)
    expect(m.tags).toEqual(expect.arrayContaining([['public-flags', { expire: 0 }], ['public-offers', { expire: 0 }]]))
    expect(m.paths).toEqual(expect.arrayContaining(['/', '/categories', '/raayonit']))
  })
  it('invalidates nothing for a malformed body', async () => {
    const { POST } = await import('@/app/api/admin/inventory/flags/route')
    const res = await POST(new Request('http://localhost:3000/api/admin/inventory/flags', { method: 'POST', body: '{}' }))
    expect(res.status).toBe(400)
    expect(m.tags).toEqual([])
    expect(m.paths).toEqual([])
  })
})

describe('surfaces wait for the confirmed flag (no flash while it loads)', () => {
  it.each([
    'components/landing/GuestSuperShowcase.tsx',
    'components/home/LoggedInHome.tsx',
    'app/categories/page.tsx',
    'components/discover/CategoryEmptyState.tsx',
    'landly-mobile/src/app/(tabs)/index.tsx',
    'landly-mobile/src/app/(tabs)/perks.tsx',
    'landly-mobile/src/components/CategoryEmptyState.tsx',
  ])('%s', (file) => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain('useRaayonitConfirmed')
    expect(source).not.toContain('useRaayonitDisplay')
  })
})

describe('native route gates', () => {
  it.each(['landly-mobile/src/app/(tabs)/raayonit.tsx', 'landly-mobile/src/app/raayonit-card.tsx'])('%s redirects to Home while off', (file) => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain('const gate = useRaayonitGate()')
    expect(source).toContain(`if (gate === 'off') return <Redirect href="/" />`)
    expect(source).toContain(`if (gate === 'pending') return`)
  })
})
