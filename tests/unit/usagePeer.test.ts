import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MIRROR_NONCE_HEADER, MIRROR_SIG_HEADER, MIRROR_TS_HEADER, signRequest } from '@/lib/inventory/raayonitMirrorProtocol'
import {
  USAGE_PEER_FROM_HEADER, USAGE_PEER_HOP_HEADER, USAGE_PEER_NONCE_HEADER, USAGE_PEER_SIG_HEADER, USAGE_PEER_TS_HEADER, signUsagePeer, usageNonceId, usagePeerMessage, usagePeerProblem,
} from '@/lib/usage/usagePeerProtocol'

// The signed DEV <-> PROD usage read: contract, receiving route and sending client. Nothing here touches a real project.

const SECRET = 'x'.repeat(32)
const mocks = vi.hoisted(() => ({
  nonces: new Set<string>(),
  local: null as unknown,
  localError: null as Error | null,
  localCalls: 0,
  projectId: 'landly-dev',
  nonceDown: false,
}))
class ForeignProjectError extends Error {}
vi.mock('@/lib/firebase/admin', () => ({
  getAdminProjectId: () => mocks.projectId,
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        create: async () => {
          if (mocks.nonceDown) throw Object.assign(new Error('14 UNAVAILABLE'), { code: 14 })
          if (mocks.nonces.has(id)) throw Object.assign(new Error('6 ALREADY_EXISTS'), { code: 6 })
          mocks.nonces.add(id)
        },
      }),
    }),
  }),
}))
vi.mock('@/lib/usage/usageSources.server', async (original) => ({
  ...(await original<typeof import('@/lib/usage/usageSources.server')>()),
  ForeignProjectError,
  loadLocalUsageSource: async () => {
    mocks.localCalls++
    if (mocks.localError) throw mocks.localError
    return mocks.local
  },
}))

const { GET } = await import('@/app/api/admin/usage/peer/route')
const { fetchPeerUsageSource } = await import('@/lib/usage/usageSources.server')

const NOW = 1_800_000_000_000
const URL_ = 'https://dev.golandly.com/api/admin/usage/peer?month=2026-11'
const cfg = { secret: SECRET, peerUrl: 'https://dev.golandly.com', bypass: null as string | null }

function headers(over: Record<string, string | undefined> = {}, from: 'prod' | 'dev' = 'prod', month = '2026-11', ts = String(Date.now()), nonce = `n-${Math.random()}`) {
  const base: Record<string, string> = {
    [USAGE_PEER_HOP_HEADER]: '1',
    [USAGE_PEER_FROM_HEADER]: from,
    [USAGE_PEER_TS_HEADER]: ts,
    [USAGE_PEER_NONCE_HEADER]: nonce,
    [USAGE_PEER_SIG_HEADER]: signUsagePeer(SECRET, from, month, ts, nonce),
  }
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete base[k]
    else base[k] = v
  }
  return base
}
const call = (h: Record<string, string>, url = URL_) => GET(new Request(url, { headers: h }))

beforeEach(() => {
  mocks.nonces.clear()
  mocks.localError = null
  mocks.localCalls = 0
  mocks.projectId = 'landly-dev'
  mocks.local = { projectId: 'landly-dev', month: '2026-11', months: ['2026-11'], counters: {}, lifetime: { sms: 1, whatsapp: 2 }, quota: {}, tranzila: { configured: false, transactions: 0, volumeIls: 0, unavailable: false }, subscriptions: [] }
  vi.stubEnv('RAAYONIT_MIRROR_SECRET', SECRET)
  vi.stubEnv('RAAYONIT_MIRROR_PEER_URL', 'https://www.golandly.com')
})

describe('signature contract', () => {
  it('accepts a fresh signature and refuses a tampered month, origin, timestamp, nonce or secret', () => {
    const ts = String(NOW)
    const sig = signUsagePeer(SECRET, 'prod', '2026-11', ts, 'n1')
    const ok = (over: Partial<{ from: 'prod' | 'dev'; month: string; ts: string; nonce: string; sig: string; secret: string }> = {}) =>
      usagePeerProblem(over.secret ?? SECRET, over.from ?? 'prod', over.month ?? '2026-11', { ts: over.ts ?? ts, nonce: over.nonce ?? 'n1', sig: over.sig ?? sig }, NOW)
    expect(ok()).toBeNull()
    expect(ok({ month: '2026-10' })).toBe('bad-signature')
    expect(ok({ from: 'dev' })).toBe('bad-signature')
    expect(ok({ nonce: 'n2' })).toBe('bad-signature')
    expect(ok({ secret: 'y'.repeat(32) })).toBe('bad-signature')
    expect(ok({ sig: '' })).toBe('missing')
  })

  it('expires after 60 seconds, either way round', () => {
    const at = (ms: number) => usagePeerProblem(SECRET, 'prod', '2026-11', { ts: String(NOW - ms), nonce: 'n', sig: signUsagePeer(SECRET, 'prod', '2026-11', String(NOW - ms), 'n') }, NOW)
    expect(at(59_000)).toBeNull()
    expect(at(61_000)).toBe('expired')
    expect(at(-61_000)).toBe('expired')
  })

  it('is domain-separated from the Raayonit mirror: a mirror signature never opens the usage read', () => {
    const ts = String(NOW)
    const body = JSON.stringify({ v: 1, from: 'prod', at: NOW, nonce: 'n1', mode: 'live', ops: [] })
    const mirror = signRequest(SECRET, ts, 'n1', body)
    expect(usagePeerProblem(SECRET, 'prod', '2026-11', { ts, nonce: 'n1', sig: mirror }, NOW)).toBe('bad-signature')
    expect(usagePeerMessage('prod', '2026-11')).toBe('usage-peer:v1:GET:prod:2026-11')
    expect(MIRROR_SIG_HEADER).not.toBe(USAGE_PEER_SIG_HEADER)
    expect(MIRROR_TS_HEADER).not.toBe(USAGE_PEER_TS_HEADER)
    expect(MIRROR_NONCE_HEADER).not.toBe(USAGE_PEER_NONCE_HEADER)
  })

  it('keeps usage nonces apart in the shared nonce collection', () => {
    expect(usageNonceId('abc-123')).toBe('usage-abc-123')
    expect(usageNonceId('a/b c')).toBe('usage-a_b_c')
  })
})

describe('GET /api/admin/usage/peer', () => {
  it('answers a signed call from the other environment with this project\'s raw units', async () => {
    const res = await call(headers())
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect((await res.json()).projectId).toBe('landly-dev')
    expect(mocks.localCalls).toBe(1)
  })

  it('refuses a call without the hop header', async () => {
    expect((await call(headers({ [USAGE_PEER_HOP_HEADER]: undefined }))).status).toBe(400)
    expect((await call(headers({ [USAGE_PEER_HOP_HEADER]: '0' }))).status).toBe(400)
    expect(mocks.localCalls).toBe(0)
  })

  it('refuses a bad month, a bad origin, a missing, wrong or expired signature', async () => {
    expect((await call(headers(), 'https://x.test/api/admin/usage/peer?month=nope')).status).toBe(400)
    expect((await call(headers({ [USAGE_PEER_FROM_HEADER]: 'staging' }))).status).toBe(400)
    expect((await call(headers({ [USAGE_PEER_SIG_HEADER]: undefined }))).status).toBe(401)
    expect((await call(headers({ [USAGE_PEER_SIG_HEADER]: 'a'.repeat(64) }))).status).toBe(401)
    expect((await call(headers({}, 'prod', '2026-11', String(Date.now() - 120_000)))).status).toBe(401)
    expect((await call(headers({}, 'prod', '2026-10'))).status).toBe(401)
    expect(mocks.localCalls).toBe(0)
  })

  it('refuses a call that claims to come from this same environment', async () => {
    expect((await call(headers({}, 'dev'))).status).toBe(400)
  })

  it('is not configured without the shared secret', async () => {
    vi.stubEnv('RAAYONIT_MIRROR_SECRET', '')
    expect((await call(headers())).status).toBe(503)
  })

  it('refuses a replayed nonce', async () => {
    const h = headers()
    expect((await call(h)).status).toBe(200)
    expect((await call(h)).status).toBe(409)
    expect(mocks.localCalls).toBe(1)
    expect([...mocks.nonces][0]!.startsWith('usage-')).toBe(true)
  })

  it('answers 503, not 409, when the nonce store is down, and reads nothing', async () => {
    mocks.nonceDown = true
    try {
      const res = await call(headers())
      expect(res.status).toBe(503)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(mocks.localCalls).toBe(0)
    } finally {
      mocks.nonceDown = false
    }
  })

  it('never calls the other side: answering a usage read sends no request', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    expect((await call(headers())).status).toBe(200)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('maps a foreign-project document to 409 and a read failure to 502', async () => {
    mocks.localError = new ForeignProjectError('x')
    expect((await call(headers())).status).toBe(409)
    mocks.localError = new Error('UNAVAILABLE')
    expect((await call(headers())).status).toBe(502)
  })
})

describe('fetchPeerUsageSource (the sending side)', () => {
  const answer = (projectId: string, month = '2026-11') => ({ projectId, month, months: [month], counters: {}, lifetime: { sms: 0, whatsapp: 0 }, quota: {}, tranzila: {}, subscriptions: [] })
  const stub = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

  it('is unconfigured without the shared settings, and sends nothing', async () => {
    const fetcher = stub({})
    expect(await fetchPeerUsageSource('2026-11', 'prod', { config: null, fetcher })).toEqual({ status: 'unconfigured', source: null })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sends one signed GET with the hop header and the Vercel bypass, and accepts the other project\'s answer', async () => {
    const fetcher = stub(answer('landly-dev'))
    const out = await fetchPeerUsageSource('2026-11', 'prod', { config: { ...cfg, bypass: 'bypass-secret' }, fetcher, now: () => NOW, nonce: () => 'n-1' })
    expect(out.status).toBe('peer')
    const [url, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!
    expect(url).toBe('https://dev.golandly.com/api/admin/usage/peer?month=2026-11')
    expect(init.method).toBe('GET')
    const h = init.headers as Record<string, string>
    expect(h[USAGE_PEER_HOP_HEADER]).toBe('1')
    expect(h[USAGE_PEER_FROM_HEADER]).toBe('prod')
    expect(h['x-vercel-protection-bypass']).toBe('bypass-secret')
    expect(usagePeerProblem(SECRET, 'prod', '2026-11', { ts: h[USAGE_PEER_TS_HEADER]!, nonce: h[USAGE_PEER_NONCE_HEADER]!, sig: h[USAGE_PEER_SIG_HEADER]! }, NOW)).toBeNull()
    expect(init.body).toBeUndefined()
  })

  it('refuses an answer for the wrong project, a wrong month, a bad status and a network failure, without throwing', async () => {
    const run = (fetcher: typeof fetch) => fetchPeerUsageSource('2026-11', 'dev', { config: cfg, fetcher })
    expect((await run(stub(answer('landly-dev')))).status).toBe('unavailable') // DEV asked, DEV answered: not the other environment
    expect((await run(stub(answer('landly-be752', '2026-10')))).status).toBe('unavailable')
    expect((await run(stub({ error: 'Unauthorized.' }, 401))).status).toBe('unavailable')
    expect((await run(stub('garbage'))).status).toBe('unavailable')
    expect((await run((async () => { throw new Error('ECONNREFUSED') }) as unknown as typeof fetch)).status).toBe('unavailable')
    expect((await run(stub(answer('landly-be752')))).status).toBe('peer')
  })
})
