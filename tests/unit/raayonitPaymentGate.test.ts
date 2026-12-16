import { randomBytes } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPoolCodes, createSharedPool } from '@/lib/inventory/poolAdmin'
import { initiateOrder } from '@/lib/payments/initiateOrder'
import { initiateCheckout } from '@/lib/payments/checkoutClient'
import { RaayonitUnavailableError } from '@/lib/payments/paymentValidation'
import { localizedApiError } from '@/lib/api/apiError'
import { translations } from '@/lib/i18n/translations'
import { TransactionStore } from '../helpers/transactionStore'
import { offer, terminal } from '../helpers/paymentFixtures'

// The admin switch raayonitDisplay at the till: off, no Raayonit checkout is opened or continued; nothing else changes.

const mocks = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => mocks.db, getAdminProjectId: () => 'landly-dev' }))
vi.mock('@/lib/firebase/verifyRequestUser', () => ({
  requireVerifiedCustomerUid: async () => 'user',
  RequestAuthError: class extends Error { status = 401 },
}))
vi.mock('@/lib/auth/uidRateLimit', () => ({ checkUidRateLimit: async () => null }))

beforeAll(() => {
  process.env.POOL_CODES_KEY = randomBytes(32).toString('base64')
})
beforeEach(() => {
  vi.stubEnv('RAAYONIT_DISPLAY_ENABLED', '')
  vi.stubEnv('TRANZILA_TERMINAL', terminal)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const FLAGS = 'system_config/feature_flags'
const { businessId: _omit, ...base } = offer
void _omit
const raayonit = { ...base, businessName: 'Multi', totalQuantity: null, fulfillmentType: 'raayonit_pool', poolId: 'offer', perkScope: 'multi_chain', brandName: 'Multi' }

async function world(display: unknown) {
  const store = new TransactionStore()
  store.seed('offers/offer', raayonit)
  const poolId = await createSharedPool(store.db as never, { title: 'Tav', faceValueAgorot: 2000, priceAgorot: 1025, warningThreshold: 1, unitCostAgorot: 0 })
  store.seed('offers/offer', { ...raayonit, poolId })
  await addPoolCodes(store.db as never, poolId, ['X1', 'X2'])
  if (display !== undefined) store.seed(FLAGS, { raayonitDisplay: display })
  mocks.db = store.db
  return store
}

describe('initiateOrder and the raayonitDisplay switch', () => {
  it.each([false, 'false', '0', 'off'])('refuses a Raayonit order when the flag is %j, writing nothing', async (value) => {
    const store = await world(value)
    const before = store.snapshot()
    await expect(initiateOrder(store.db, 'user', 'offer', terminal)).rejects.toBeInstanceOf(RaayonitUnavailableError)
    expect(store.snapshot()).toEqual(before)
  })

  it.each([true, undefined])('allows it when the flag is %j', async (value) => {
    const store = await world(value)
    await expect(initiateOrder(store.db, 'user', 'offer', terminal)).resolves.toMatchObject({ orderId: 'user_offer', fulfillmentType: 'raayonit_pool' })
  })

  it('refuses before sandbox demo stock or a restart touches anything', async () => {
    const store = await world(false)
    const before = store.snapshot()
    await expect(initiateOrder(store.db, 'user', 'offer', terminal, { sandbox: { restart: true } })).rejects.toBeInstanceOf(RaayonitUnavailableError)
    expect(store.snapshot()).toEqual(before)
  })

  it('refuses to continue an order opened before the switch was turned off, and resumes it once it is back on', async () => {
    const store = await world(true)
    await initiateOrder(store.db, 'user', 'offer', terminal)
    store.seed(FLAGS, { raayonitDisplay: false })
    const before = store.snapshot()
    await expect(initiateOrder(store.db, 'user', 'offer', terminal, { acceptTerms: true })).rejects.toBeInstanceOf(RaayonitUnavailableError)
    expect(store.snapshot()).toEqual(before)
    store.seed(FLAGS, { raayonitDisplay: true })
    await expect(initiateOrder(store.db, 'user', 'offer', terminal, { acceptTerms: true })).resolves.toMatchObject({ termsAccepted: true })
  })

  it('recognises a pending Raayonit order by its own type when the offer is gone', async () => {
    const store = await world(true)
    await initiateOrder(store.db, 'user', 'offer', terminal)
    await (store.db.collection('offers').doc('offer') as unknown as { delete: () => Promise<void> }).delete()
    store.seed(FLAGS, { raayonitDisplay: false })
    await expect(initiateOrder(store.db, 'user', 'offer', terminal, { acceptTerms: true })).rejects.toBeInstanceOf(RaayonitUnavailableError)
  })

  it('lets RAAYONIT_DISPLAY_ENABLED win over the document, both ways', async () => {
    vi.stubEnv('RAAYONIT_DISPLAY_ENABLED', '0')
    let store = await world(true)
    await expect(initiateOrder(store.db, 'user', 'offer', terminal)).rejects.toBeInstanceOf(RaayonitUnavailableError)
    vi.stubEnv('RAAYONIT_DISPLAY_ENABLED', '1')
    store = await world(false)
    await expect(initiateOrder(store.db, 'user', 'offer', terminal)).resolves.toMatchObject({ orderId: 'user_offer' })
  })

  it('fails closed when the flag cannot be read', async () => {
    const store = await world(true)
    const db = {
      ...store.db,
      collection: (name: string) => (name === 'system_config'
        ? { doc: () => ({ get: async () => { throw new Error('firestore down') } }) }
        : store.db.collection(name)),
    } as unknown as typeof store.db
    await expect(initiateOrder(db, 'user', 'offer', terminal)).rejects.toThrow('firestore down')
    expect(store.read('orders/user_offer')).toBeUndefined()
  })

  it('does not touch a non-Raayonit offer, or even read the flag for it', async () => {
    const store = await world(false)
    store.seed('offers/local', { ...offer, businessId: 'biz' })
    const read: string[] = []
    const db = { ...store.db, collection: (name: string) => { read.push(name); return store.db.collection(name) } } as unknown as typeof store.db
    const result = await initiateOrder(db, 'user', 'local', terminal).catch((error: unknown) => error)
    expect(result).not.toBeInstanceOf(RaayonitUnavailableError)
    expect(read).not.toContain('system_config')
  })
})

describe('POST /api/payments/initiate', () => {
  const post = async (body: object) => {
    const { POST } = await import('@/app/api/payments/initiate/route')
    return POST(new Request('http://localhost:3000/api/payments/initiate', { method: 'POST', body: JSON.stringify(body) }))
  }

  it.each([{}, { acceptTerms: true }, { repeat: true }, { repeat: true, acceptTerms: true }])('answers 403 raayonit_unavailable for %j', async (extra) => {
    // Local `next dev` without a terminal: the payment sandbox, which needs no gateway credentials.
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('LANDLY_VERCEL', '')
    vi.stubEnv('LANDLY_VERCEL_ENV', '')
    vi.stubEnv('TRANZILA_TERMINAL', '')
    const store = await world(false)
    const res = await post({ offerId: 'offer', ...extra })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Raayonit vouchers are currently unavailable.', code: 'raayonit_unavailable' })
    expect(store.count('orders')).toBe(0)
  })
})

describe('what the clients make of the refusal', () => {
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => Response.json(body, { status }))

  it('the app reads it as unavailable, not as an expired session', async () => {
    answer(403, { error: 'x', code: 'raayonit_unavailable' })
    expect(await initiateCheckout('tok', 'o')).toMatchObject({ ok: false, reason: 'raayonitUnavailable' })
  })

  it('any other 403 is still unauthorized', async () => {
    answer(403, { error: 'x', code: 'forbidden' })
    expect(await initiateCheckout('tok', 'o')).toMatchObject({ ok: false, reason: 'unauthorized' })
  })

  it.each(['he', 'en', 'ru', 'fr', 'es'] as const)('has a brand-neutral message in %s', (lang) => {
    const t = (key: keyof typeof translations.en) => translations[lang][key]
    const message = localizedApiError({ code: 'raayonit_unavailable' }, t, 'checkout_error_generic')
    expect(message).toBe(translations[lang].api_err_raayonit_unavailable)
    expect(message.length).toBeGreaterThan(10)
    expect(message).not.toMatch(/raayonit|רעיונית|super tav|סופר תו/i)
  })
})
