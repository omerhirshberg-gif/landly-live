import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryFirestore } from '../helpers/memoryFirestore'

// The public and cost-amplifying limits are held in Firestore, so a second serverless instance (a fresh module, with empty
// per-process counters) shares the same ceiling instead of handing out a fresh budget.
const store = vi.hoisted(() => ({ current: null as unknown as MemoryFirestore }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => store.current.db }))

const req = (ip: string) => new Request('https://test.invalid', { headers: { 'x-vercel-forwarded-for': ip } })
// A new "instance": module state (the in-memory counters) starts empty, Firestore is the same.
const instance = () => { vi.resetModules() }

beforeEach(() => {
  instance()
  vi.stubEnv('VERCEL', '1')
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  store.current = new MemoryFirestore()
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('passkey routes', () => {
  it('one IP spending its verify budget on one instance is limited on another', async () => {
    const a = (await import('@/lib/auth/passkeyRateLimit')).isPasskeyRateLimited
    for (let i = 0; i < 20; i++) expect(await a('verify', req('192.0.2.1'))).toBe(false)
    expect(await a('verify', req('192.0.2.1'))).toBe(true)
    instance()
    const b = (await import('@/lib/auth/passkeyRateLimit')).isPasskeyRateLimited
    expect(await b('verify', req('192.0.2.1'))).toBe(true)
    expect(await b('verify', req('198.51.100.9'))).toBe(false)
  })

  it('options and verify keep separate budgets, and the window expires', async () => {
    const { isPasskeyRateLimited } = await import('@/lib/auth/passkeyRateLimit')
    for (let i = 0; i < 20; i++) await isPasskeyRateLimited('verify', req('192.0.2.2'))
    expect(await isPasskeyRateLimited('verify', req('192.0.2.2'))).toBe(true)
    expect(await isPasskeyRateLimited('options', req('192.0.2.2'))).toBe(false)
    vi.advanceTimersByTime(61_000)
    instance()
    const fresh = (await import('@/lib/auth/passkeyRateLimit')).isPasskeyRateLimited
    expect(await fresh('verify', req('192.0.2.2'))).toBe(false)
  })

  it('writes a TTL-able window document, with the key hashed and never stored', async () => {
    const { isPasskeyRateLimited } = await import('@/lib/auth/passkeyRateLimit')
    await isPasskeyRateLimited('options', req('203.0.113.7'))
    const docs = store.current.list('rateLimits')
    const [[id, data]] = Object.entries(docs)
    expect(id.startsWith('passkey-options_')).toBe(true)
    expect(JSON.stringify(docs)).not.toContain('203.0.113.7')
    expect(data).toMatchObject({ count: 1 })
    expect(data.expiresAt).toBeDefined()
  })
})

describe('reverse geocoding', () => {
  it('a client over its budget on one instance is limited on the next', async () => {
    const make = (await import('@/lib/maps/reverseGeocodeLimit')).createIpRateLimiter
    const one = make(30)
    for (let i = 0; i < 30; i++) expect(await one(req('192.0.2.3'))).toBe(false)
    expect(await one(req('192.0.2.3'))).toBe(true)
    instance()
    const two = (await import('@/lib/maps/reverseGeocodeLimit')).createIpRateLimiter(30)
    expect(await two(req('192.0.2.3'))).toBe(true)
  })
})

describe('signed-in budgets', () => {
  it.each([['wallet', 10], ['business', 60], ['passkeys', 20]] as const)('%s is shared across instances (it used to be per process only)', async (scope, max) => {
    const first = (await import('@/lib/auth/uidRateLimit')).checkUidRateLimit
    for (let i = 0; i < max; i++) expect(await first(scope, 'member')).toBeNull()
    expect((await first(scope, 'member'))?.status).toBe(429)
    instance()
    const second = (await import('@/lib/auth/uidRateLimit')).checkUidRateLimit
    expect((await second(scope, 'member'))?.status).toBe(429)
    expect(await second(scope, 'someone-else')).toBeNull()
  })
})

describe('the durable layer fails open', () => {
  it('a Firestore outage never locks members out; the per-process count still applies', async () => {
    store.current = { db: { collection: () => { throw new Error('UNAVAILABLE') } } } as unknown as MemoryFirestore
    const check = (await import('@/lib/auth/uidRateLimit')).checkUidRateLimit
    for (let i = 0; i < 10; i++) expect(await check('wallet', 'm')).toBeNull()
    expect((await check('wallet', 'm'))?.status).toBe(429)
  })
})

describe('cost-incurring budgets fail closed', () => {
  const outage = () => { store.current = { db: { collection: () => { throw new Error('UNAVAILABLE') } } } as unknown as MemoryFirestore }

  it.each(['payment', 'contact'] as const)('%s is refused while Firestore is down', async (scope) => {
    outage()
    const check = (await import('@/lib/auth/uidRateLimit')).checkUidRateLimit
    expect((await check(scope, 'm'))?.status).toBe(429)
  })

  it('the support, partner and deletion forms are refused', async () => {
    outage()
    const forms = await import('@/lib/auth/contactFormRateLimit')
    expect(await forms.isSupportMessageRateLimited(req('192.0.2.10'))).toBe(true)
    expect(await forms.isBusinessInquiryRateLimited(req('192.0.2.10'))).toBe(true)
    expect(await forms.isDeletionRequestUidRateLimited('m')).toBe(true)
  })

  it('verification mail, password-reset mail and geocoding are refused', async () => {
    outage()
    const verification = await import('@/lib/auth/verificationRateLimit')
    expect(await verification.isVerificationIpRateLimited(req('192.0.2.11'))).toBe(true)
    expect(await verification.isVerificationUidRateLimited('m')).toBe(true)
    expect(await (await import('@/lib/auth/passwordResetRateLimit')).isPasswordResetRateLimited(req('192.0.2.11'))).toBe(true)
    expect(await (await import('@/lib/maps/reverseGeocodeLimit')).createIpRateLimiter(30)(req('192.0.2.11'))).toBe(true)
  })
})
