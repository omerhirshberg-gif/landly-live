import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryFirestore } from '../helpers/memoryFirestore'

// The DEV <-> PROD hardening: the nonce claim (409 only for a real replay), the mirror route's storage / apply / byte-size answers, the outbox drain
// (dead entries never starve live ones, one bad entry never stops the rest), decision mirroring that can never fail a saved decision, and cards resolved
// in THIS project when a row carries the other environment's ids. Nothing here touches a real project or the network.

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  db: null as unknown,
  applyThrows: false,
  auditDown: false,
  mirrorResult: null as unknown,
  audits: [] as string[],
}))

vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => mocks.db, getAdminProjectId: () => 'landly-dev' }))
vi.mock('@/lib/admin/adminAuth', () => ({ requireAdminAuth: () => null }))
vi.mock('@/lib/admin/revalidateHome', () => ({ revalidateGuestHome: vi.fn() }))
vi.mock('@/lib/firebase/offersCache.server', () => ({ revalidatePublicOffers: vi.fn() }))
vi.mock('@/lib/flags/featureFlags.server', () => ({ isRaayonitDisplayEnabled: async () => true }))
vi.mock('@/lib/translate/cloudTranslate', () => ({ isTranslationEnabled: () => false, cloudTranslator: {} }))
vi.mock('@/lib/admin/auditLog', () => ({
  writeAudit: async (_db: unknown, _req: unknown, entry: { action: string; targetId: string }) => {
    if (mocks.auditDown) throw new Error('audit store down')
    mocks.audits.push(`${entry.action}:${entry.targetId}`)
  },
}))
vi.mock('@/lib/inventory/raayonitMirrorApply', async (original) => {
  const real = await original<typeof import('@/lib/inventory/raayonitMirrorApply')>()
  return { ...real, applyMirrorOps: async (...args: Parameters<typeof real.applyMirrorOps>) => { if (mocks.applyThrows) throw new Error('firestore exploded'); return real.applyMirrorOps(...args) } }
})
vi.mock('@/lib/inventory/raayonitMirrorBridge', async (original) => {
  const real = await original<typeof import('@/lib/inventory/raayonitMirrorBridge')>()
  return { ...real, mirrorDecided: async (...args: Parameters<typeof real.mirrorDecided>) => (mocks.mirrorResult ? mocks.mirrorResult : real.mirrorDecided(...args)) }
})

const { claimNonce, isAlreadyExists } = await import('@/lib/inventory/mirrorNonce.server')
const { MAX_BODY_BYTES, MIRROR_HOP_HEADER, MIRROR_NONCE_HEADER, MIRROR_SIG_HEADER, MIRROR_TS_HEADER, mirrorConfig, signRequest } = await import('@/lib/inventory/raayonitMirrorProtocol')
const bridge = await import('@/lib/inventory/raayonitMirrorBridge')
const { DEAD_NEXT_AT, OUTBOX, cardIdsForChanges, drainOutbox } = bridge
const { approveBusinessChange, linkedFailure } = await import('@/lib/inventory/ledger/businessChangeApproval')
const { linkedFailures } = await import('@/lib/inventory/raayonitChangedList')
const { PaymentError } = await import('@/lib/payments/paymentValidation')
const mirrorRoute = await import('@/app/api/admin/raayonit/mirror/route')
const changesRoute = await import('@/app/api/admin/inventory/changes/route')

const SECRET = 'a-very-long-shared-secret-for-tests'
let store: MemoryFirestore
beforeEach(() => {
  store = new MemoryFirestore()
  mocks.db = store.db
  mocks.applyThrows = false
  mocks.auditDown = false
  mocks.mirrorResult = null
  mocks.audits = []
})

const storageDown = (collection: string, base: { collection: (n: string) => unknown }) => ({
  ...base,
  collection: (n: string) => (n === collection ? { doc: () => ({ create: async () => { throw Object.assign(new Error('14 UNAVAILABLE'), { code: 14 }) } }) } : base.collection(n)),
})

// --- the nonce -----------------------------------------------------------------------------------------------------------------------------------------

describe('claimNonce', () => {
  it('claims once, then reports a replay', async () => {
    expect(await claimNonce(store.db as never, 'n-1', 1000)).toBe('ok')
    expect(await claimNonce(store.db as never, 'n-1', 1000)).toBe('replay')
    expect(store.read('raayonit_mirror_nonces/n-1')).toBeDefined()
  })
  it('stores an expiresAt for the TTL, ten minutes ahead', async () => {
    await claimNonce(store.db as never, 'n-2', 1_000_000)
    expect((store.read('raayonit_mirror_nonces/n-2')!.expiresAt as { toMillis: () => number }).toMillis()).toBe(1_000_000 + 10 * 60 * 1000)
  })
  it('a storage failure is "unavailable", never a replay, and never throws', async () => {
    expect(await claimNonce(storageDown('raayonit_mirror_nonces', store.db) as never, 'n-3')).toBe('unavailable')
  })
  it('recognises ALREADY_EXISTS in every form the SDK reports it, and nothing else', () => {
    expect([6, 'already-exists', 'ALREADY_EXISTS'].every((code) => isAlreadyExists({ code }))).toBe(true)
    expect([14, 5, undefined, 'unavailable'].some((code) => isAlreadyExists({ code }))).toBe(false)
    expect(isAlreadyExists(null)).toBe(false)
  })
  it('the TTL is declared in firebase.indexes.json in the exact shape the other TTLs deploy with', () => {
    const json = JSON.parse(readFileSync('firebase.indexes.json', 'utf8')) as { fieldOverrides: Record<string, unknown>[] }
    const ttl = json.fieldOverrides.filter((f) => f.collectionGroup === 'raayonit_mirror_nonces')
    expect(ttl).toEqual([{ collectionGroup: 'raayonit_mirror_nonces', fieldPath: 'expiresAt', ttl: true, indexes: [] }])
    // One override per collection group and field, or the deploy is refused.
    const pairs = json.fieldOverrides.map((f) => `${f.collectionGroup}/${f.fieldPath}`)
    expect(new Set(pairs).size).toBe(pairs.length)
  })
})

// --- POST /api/admin/raayonit/mirror --------------------------------------------------------------------------------------------------------------------

describe('POST /api/admin/raayonit/mirror', () => {
  beforeEach(() => { process.env.RAAYONIT_MIRROR_SECRET = SECRET; process.env.RAAYONIT_MIRROR_PEER_URL = 'https://peer.example' })
  afterEach(() => { delete process.env.RAAYONIT_MIRROR_SECRET; delete process.env.RAAYONIT_MIRROR_PEER_URL })

  const signed = (nonce = `n-${Math.random()}`, extra: Record<string, unknown> = {}) => {
    const at = Date.now()
    const body = JSON.stringify({ v: 1, from: 'prod', at, nonce, mode: 'live', ops: [], ...extra })
    const ts = String(at)
    return new Request('https://dev.example/api/admin/raayonit/mirror', {
      method: 'POST', body,
      headers: { [MIRROR_HOP_HEADER]: '1', [MIRROR_TS_HEADER]: ts, [MIRROR_NONCE_HEADER]: nonce, [MIRROR_SIG_HEADER]: signRequest(SECRET, ts, nonce, body) },
    })
  }

  it('applies a fresh call, then answers 409 to the same nonce', async () => {
    const first = await mirrorRoute.POST(signed('same'))
    expect(first.status).toBe(200)
    const again = await mirrorRoute.POST(signed('same'))
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ error: 'Replayed request.' })
  })
  it('answers 503 (retryable), not 409, when the nonce store is down', async () => {
    mocks.db = storageDown('raayonit_mirror_nonces', store.db)
    const res = await mirrorRoute.POST(signed())
    expect(res.status).toBe(503)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
  it('answers a JSON 502 with no-store when applying the ops throws', async () => {
    mocks.applyThrows = true
    const res = await mirrorRoute.POST(signed())
    expect(res.status).toBe(502)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ error: 'Could not apply the mirrored changes.' })
  })
  it('measures the body in bytes: Hebrew text under the limit in characters but over it in bytes is refused', async () => {
    const chars = Math.floor(MAX_BODY_BYTES * 0.6)
    const text = 'ש'.repeat(chars)
    expect(text.length).toBeLessThan(MAX_BODY_BYTES)
    expect(Buffer.byteLength(text, 'utf8')).toBeGreaterThan(MAX_BODY_BYTES)
    const res = await mirrorRoute.POST(new Request('https://dev.example/api/admin/raayonit/mirror', { method: 'POST', body: text, headers: { [MIRROR_HOP_HEADER]: '1' } }))
    expect(res.status).toBe(413)
  })
  it('refuses an envelope whose nonce is not the signed header nonce', async () => {
    expect((await mirrorRoute.POST(signed('header-nonce', { nonce: 42 }))).status).toBe(401)
  })
})

// --- the outbox drain -----------------------------------------------------------------------------------------------------------------------------------

describe('drainOutbox', () => {
  const cfg = mirrorConfig({ RAAYONIT_MIRROR_SECRET: SECRET, RAAYONIT_MIRROR_PEER_URL: 'https://peer.example' })
  const ok = () => vi.fn(async () => new Response(JSON.stringify({ ok: true, errors: [] }), { status: 200 }))
  const down = () => vi.fn(async () => { throw new Error('ECONNREFUSED') })
  const ops = JSON.stringify([{ type: 'pullChanges' }])
  const entry = (id: string, d: Record<string, unknown>) => store.seed(`${OUTBOX}/${id}`, { ops, mode: 'live', attempts: 1, nextAt: 0, dead: false, ...d })

  it('dead entries from an older version never starve a live one: they are parked and the live one behind them is sent', async () => {
    for (let i = 0; i < 30; i++) entry(`dead-${String(i).padStart(2, '0')}`, { dead: true, attempts: 20, nextAt: 10 })
    entry('live', { nextAt: 10 })
    const fetcher = ok()
    expect(await drainOutbox(store.db as never, { config: cfg, fetcher: fetcher as never, now: () => 1000 })).toEqual({ sent: 1, failed: 0 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(store.read(`${OUTBOX}/live`)).toBeUndefined()
    expect(Object.values(store.list(OUTBOX)).every((d) => d.dead === true && d.nextAt === DEAD_NEXT_AT)).toBe(true)
  })
  it('an entry that reaches MAX_ATTEMPTS is parked at DEAD_NEXT_AT and is never due again', async () => {
    entry('last', { attempts: 19, nextAt: 10 })
    const r = await drainOutbox(store.db as never, { config: cfg, fetcher: down() as never, now: () => 1000 })
    expect(r).toEqual({ sent: 0, failed: 1 })
    expect(store.read(`${OUTBOX}/last`)).toMatchObject({ attempts: 20, dead: true, nextAt: DEAD_NEXT_AT })
    const fetcher = ok()
    expect(await drainOutbox(store.db as never, { config: cfg, fetcher: fetcher as never, now: () => 9_000_000_000_000 })).toEqual({ sent: 0, failed: 0 })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('a failure below MAX_ATTEMPTS backs off and stays alive', async () => {
    entry('retry', { attempts: 2, nextAt: 10 })
    await drainOutbox(store.db as never, { config: cfg, fetcher: down() as never, now: () => 1000 })
    expect(store.read(`${OUTBOX}/retry`)).toMatchObject({ attempts: 3, dead: false, nextAt: 1000 + 8 * 60_000 })
  })
  it('malformed ops are parked as dead without a send, and the entries after them are still delivered', async () => {
    entry('a-bad-json', { ops: '{not json' })
    entry('b-not-ops', { ops: JSON.stringify([{ nope: 1 }]) })
    entry('c-good', {})
    const fetcher = ok()
    expect(await drainOutbox(store.db as never, { config: cfg, fetcher: fetcher as never, now: () => 1000 })).toEqual({ sent: 1, failed: 2 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(store.read(`${OUTBOX}/a-bad-json`)).toMatchObject({ dead: true, nextAt: DEAD_NEXT_AT, lastError: 'unreadable ops' })
    expect(store.read(`${OUTBOX}/b-not-ops`)).toMatchObject({ dead: true, nextAt: DEAD_NEXT_AT })
    expect(store.read(`${OUTBOX}/c-good`)).toBeUndefined()
  })
  it('one entry whose write throws never stops the others', async () => {
    entry('a-broken', {})
    entry('b-fine', {})
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const real = store.db as any
    const db = {
      ...real,
      collection: (name: string) => {
        const col = real.collection(name)
        if (name !== OUTBOX) return col
        return {
          ...col,
          where: (field: string, op: string, value: unknown) => ({
            limit: (n: number) => ({
              get: async () => {
                const snap = await col.where(field, op, value).limit(n).get()
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                return { ...snap, docs: snap.docs.map((d: any) => (d.id === 'a-broken' ? { ...d, ref: { ...d.ref, delete: async () => { throw new Error('write failed') } } } : d)) }
              },
            }),
            get: () => col.where(field, op, value).get(),
          }),
        }
      },
    }
    expect(await drainOutbox(db as never, { config: cfg, fetcher: ok() as never, now: () => 1000 })).toEqual({ sent: 1, failed: 1 })
    expect(store.read(`${OUTBOX}/b-fine`)).toBeUndefined()
  })
  it('does nothing when the bridge is not configured', async () => {
    entry('x', {})
    expect(await drainOutbox(store.db as never, { config: null })).toEqual({ sent: 0, failed: 0 })
  })
})

// --- cards of this project ------------------------------------------------------------------------------------------------------------------------------

const card = (id: string, data: Record<string, unknown>) => store.seed(`offers/${id}`, { fulfillmentType: 'raayonit_pool', published: true, ...data })
const change = (id: string, data: Record<string, unknown>) => store.seed(`businessChanges/${id}`, { supplierId: 'raayonit', status: 'pending', ...data })

describe('cardIdsForChanges', () => {
  it('replaces the other environment\'s offerId with this project\'s card, found by sourceKey', async () => {
    card('dev-card', { sourceKey: 'raayonit:l-1' })
    change('c1', { kind: 'removed', key: 'l-1', payload: { offerId: 'PROD-ID' } })
    expect(await cardIdsForChanges(store.db as never, ['c1'])).toEqual(['dev-card'])
  })
  it('resolves a foreign reuseOfferId of a new business through its brand key', async () => {
    card('dev-new', { sourceKey: 'raayonit:l-2' })
    change('c2', { kind: 'added', key: 'l-2', payload: { reuseOfferId: 'PROD-REUSE' } })
    expect(await cardIdsForChanges(store.db as never, ['c2'])).toEqual(['dev-new'])
  })
  it('keeps a local id that exists, returns no id of a missing card, and skips rows of other suppliers', async () => {
    card('local', { sourceKey: 'raayonit:l-3' })
    change('c3', { kind: 'updated', key: 'l-3', payload: { offerId: 'local' } })
    change('c4', { kind: 'removed', key: 'l-404', payload: { offerId: 'PROD-ONLY' } })
    store.seed('businessChanges/c5', { supplierId: 'other', kind: 'removed', key: 'l-3', payload: { offerId: 'local' } })
    expect(await cardIdsForChanges(store.db as never, ['c3', 'c4', 'c5', 'c3', 'missing-row'])).toEqual(['local'])
  })
})

describe('approving a new business with a reuseOfferId from the other environment', () => {
  it('reuses this project\'s card and points the row at it', async () => {
    card('dev-archived', { sourceKey: 'retired:dev-archived', archivedSourceKey: 'raayonit:l-9', published: false })
    change('add-1', { kind: 'added', key: 'l-9', payload: { brand: { key: 'l-9', nameHe: 'עסק', branches: [] }, reuseOfferId: 'PROD-ID', known: true } })
    const apply = vi.fn(async () => ({}))
    const r = await approveBusinessChange(store.db as never, 'add-1', 'admin', true, { apply: apply as never })
    expect(r.applied).toBe('published')
    const partial = (apply.mock.calls[0] as unknown as [unknown, { partial: { reuse?: Map<string, string> } }])[1].partial
    expect([...(partial.reuse ?? new Map())]).toEqual([['l-9', 'dev-archived']])
    expect(store.read('businessChanges/add-1')!.payload).toMatchObject({ reuseOfferId: 'dev-archived' })
  })
  it('leaves the row alone when no local card matches (the sync then matches by key)', async () => {
    change('add-2', { kind: 'added', key: 'l-10', payload: { brand: { key: 'l-10', nameHe: 'חדש', branches: [] }, reuseOfferId: 'PROD-ID' } })
    const apply = vi.fn(async () => ({}))
    await approveBusinessChange(store.db as never, 'add-2', 'admin', true, { apply: apply as never })
    expect((apply.mock.calls[0] as unknown as [unknown, { partial: { reuse?: unknown } }])[1].partial.reuse).toBeUndefined()
    expect(store.read('businessChanges/add-2')!.payload).toMatchObject({ reuseOfferId: 'PROD-ID' })
  })
})

// --- mirroring a saved decision --------------------------------------------------------------------------------------------------------------------------

describe('mirrorDecided', () => {
  const cfg = mirrorConfig({ RAAYONIT_MIRROR_SECRET: SECRET, RAAYONIT_MIRROR_PEER_URL: 'https://peer.example' })
  it('never throws: a storage failure comes back as { ok: false, error }', async () => {
    const broken = { collection: () => { throw new Error('firestore down') } }
    await expect(bridge.mirrorDecided(broken as never, ['c1'], 'upsert', { config: cfg })).resolves.toEqual({ ok: false, error: 'The other environment was not updated.' })
  })
  it('is skipped when unconfigured and undefined when nothing was decided', async () => {
    expect(await bridge.mirrorDecided(store.db as never, ['c1'], 'content', { config: null })).toEqual({ ok: true, skipped: true })
    expect(await bridge.mirrorDecided(store.db as never, [], 'content', { config: cfg })).toBeUndefined()
  })
})

// --- POST /api/admin/inventory/changes -----------------------------------------------------------------------------------------------------------------

describe('POST /api/admin/inventory/changes', () => {
  const post = (body: unknown) => changesRoute.POST(new Request('https://dev.example/api/admin/inventory/changes', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
  const removal = (id: string, key: string, extra: Record<string, unknown> = {}) => change(id, { kind: 'removed', key, payload: { offerId: `PROD-${key}` }, ...extra })

  it('counts only the linked changes really decided and lists the others with their status', async () => {
    card('a', { sourceKey: 'raayonit:l-a' })
    card('b', { sourceKey: 'raayonit:l-b' })
    removal('main', 'l-a')
    removal('ok', 'l-b')
    removal('done', 'l-c', { status: 'approved' })
    const res = await post({ action: 'approve', id: 'main', alsoIds: ['ok', 'done', 'gone'] })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.changed).toBe(2)
    expect(json.failed).toEqual([
      { id: 'done', status: 409, error: 'This change was already decided.' },
      { id: 'gone', status: 404, error: 'Change not found.' },
    ])
    expect(store.read('offers/a')!.published).toBe(false)
    expect(store.read('offers/b')!.published).toBe(false)
    expect(mocks.audits).toEqual(['inventory.change.approve:main', 'inventory.change.approve:ok'])
  })
  it('dismiss: a linked failure is listed and audited only for what was decided', async () => {
    removal('main', 'l-a')
    removal('done', 'l-b', { status: 'dismissed' })
    const json = await (await post({ action: 'dismiss', id: 'main', alsoIds: ['done'] })).json()
    expect(json).toMatchObject({ ok: true, changed: 1, failed: [{ id: 'done', status: 409 }] })
    expect(mocks.audits).toEqual(['inventory.change.dismiss:main'])
  })
  it('the clicked change\'s own failure is still the response error (404 / 409), never a 500', async () => {
    expect((await post({ action: 'approve', id: 'nope' })).status).toBe(404)
    removal('decided', 'l-a', { status: 'approved' })
    expect((await post({ action: 'dismiss', id: 'decided' })).status).toBe(409)
  })
  it('a mirror failure after the decision is saved is a 200 with mirror.ok false, not a 500', async () => {
    card('a', { sourceKey: 'raayonit:l-a' })
    removal('main', 'l-a')
    mocks.mirrorResult = { ok: false, error: 'The other environment was not updated.' }
    const res = await post({ action: 'approve', id: 'main' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ applied: 'archived', changed: 1, failed: [], mirror: { ok: false, error: 'The other environment was not updated.' } })
    expect(store.read('businessChanges/main')!.status).toBe('approved')
  })
  it('an audit store failure never turns a saved decision into an error', async () => {
    card('a', { sourceKey: 'raayonit:l-a' })
    removal('main', 'l-a')
    mocks.auditDown = true
    const res = await post({ action: 'approve', id: 'main' })
    expect(res.status).toBe(200)
    expect(store.read('businessChanges/main')!.status).toBe('approved')
  })
  it('an unconfigured bridge adds no mirror field', async () => {
    removal('main', 'l-gone')
    const json = await (await post({ action: 'dismiss', id: 'main' })).json()
    expect(json.mirror).toBeUndefined()
    expect(json.changed).toBe(1)
  })
})

describe('linked failures on the client', () => {
  it('linkedFailure keeps a PaymentError status and hides any other error text', () => {
    expect(linkedFailure('x', new PaymentError('Change not found.', 404))).toEqual({ id: 'x', status: 404, error: 'Change not found.' })
    expect(linkedFailure('y', new Error('5 NOT_FOUND: No document to update: projects/landly-be752/...'))).toEqual({ id: 'y', status: 500, error: 'Could not apply the change.' })
  })
  it('linkedFailures accepts the server list and drops anything malformed', () => {
    expect(linkedFailures(undefined)).toEqual([])
    expect(linkedFailures([{ id: 'a', status: 409, error: 'e' }, { id: '' }, null, 'x', { id: 'b' }])).toEqual([{ id: 'a', status: 409, error: 'e' }, { id: 'b', status: 500, error: '' }])
  })
})
