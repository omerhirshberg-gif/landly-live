import { readFileSync, readdirSync } from 'node:fs'
import { Timestamp } from 'firebase-admin/firestore'
import { describe, expect, it, vi } from 'vitest'
import {
  CARD_CONTENT_FIELDS, CARD_STATE_FIELDS, MIRROR_HOP_HEADER, MIRROR_NEVER, MIRROR_WRITE_COLLECTIONS, MAX_SKEW_MS, canonicalKey, cardHash, decode, encode, mirrorConfig, pickFields, senderWins, signRequest, signatureProblem,
} from '@/lib/inventory/raayonitMirrorProtocol'
import { deliver, drainOutbox, sendMirror } from '@/lib/inventory/raayonitMirrorBridge'
import { applyMirrorOps, findCard } from '@/lib/inventory/raayonitMirrorApply'
import { diffCatalog, type ExistingCard, type LiveEntry } from '@/lib/inventory/raayonitLiveDiff'
import { recordBusinessChanges } from '@/lib/inventory/ledger/businessChanges'
import { MemoryFirestore } from '../helpers/memoryFirestore'

const SECRET = 'a-very-long-shared-secret-for-tests'
const body = JSON.stringify({ v: 1, ops: [] })
const sign = (ts: number, nonce = 'n1', b = body, secret = SECRET) => ({ ts: String(ts), nonce, sig: signRequest(secret, String(ts), nonce, b) })

describe('HMAC signature', () => {
  const now = 1_800_000_000_000
  it('accepts a fresh, correctly signed request', () => {
    expect(signatureProblem(SECRET, sign(now), body, now)).toBeNull()
  })
  it('rejects a tampered body, a wrong secret, and missing headers', () => {
    expect(signatureProblem(SECRET, sign(now), body + ' ', now)).toBe('bad-signature')
    expect(signatureProblem(SECRET, sign(now, 'n1', body, 'another-secret-another-secret'), body, now)).toBe('bad-signature')
    expect(signatureProblem(SECRET, { ts: null, nonce: 'n', sig: 'x' }, body, now)).toBe('missing')
  })
  it('rejects a timestamp outside the five-minute window, either way', () => {
    expect(signatureProblem(SECRET, sign(now - MAX_SKEW_MS - 1), body, now)).toBe('expired')
    expect(signatureProblem(SECRET, sign(now + MAX_SKEW_MS + 1), body, now)).toBe('expired')
    expect(signatureProblem(SECRET, sign(now - MAX_SKEW_MS + 1000), body, now)).toBeNull()
  })
  it('compares in constant time and signs timestamp, nonce and body together', () => {
    expect(readFileSync('lib/inventory/raayonitMirrorProtocol.ts', 'utf8')).toContain('timingSafeEqual')
    expect(sign(now, 'n1').sig).not.toBe(sign(now, 'n2').sig)
  })
})

describe('nonce replay and the hop header on the receiving route', () => {
  const route = readFileSync('app/api/admin/raayonit/mirror/route.ts', 'utf8')
  it('refuses a call without the hop header, and a replayed nonce', () => {
    expect(route).toContain("request.headers.get(MIRROR_HOP_HEADER) !== '1'")
    expect(route).toContain('await claimNonce(db,')
    expect(readFileSync('lib/inventory/mirrorNonce.server.ts', 'utf8')).toContain("NONCE_COLLECTION = 'raayonit_mirror_nonces'")
    expect(route).toContain("if (claim === 'replay') return no(409, 'Replayed request.')")
  })
  it('only accepts a call from the OTHER environment', () => {
    expect(route).toContain('env.from === ownOrigin()')
  })
  it('the outbound call carries hop 1, the signature and the optional Vercel bypass', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true, errors: [] }), { status: 200 }))
    const cfg = mirrorConfig({ RAAYONIT_MIRROR_SECRET: SECRET, RAAYONIT_MIRROR_PEER_URL: 'https://peer.example/', VERCEL_AUTOMATION_BYPASS_SECRET: 'bypass' })!
    await deliver(cfg, { v: 1, from: 'dev', at: 1, nonce: 'abc', mode: 'live', ops: [] }, fetcher as never)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit & { headers: Record<string, string> }]
    expect(url).toBe('https://peer.example/api/admin/raayonit/mirror')
    expect(init.headers[MIRROR_HOP_HEADER]).toBe('1')
    expect(init.headers['x-vercel-protection-bypass']).toBe('bypass')
    expect(init.headers['x-raayonit-mirror-sig']).toBe(signRequest(SECRET, '1', 'abc', init.body as string))
  })
})

describe('loop prevention', () => {
  it('the applier can send nothing: it imports no sender and no fetch', () => {
    const apply = readFileSync('lib/inventory/raayonitMirrorApply.ts', 'utf8')
    expect(apply).not.toMatch(/raayonitMirrorBridge/)
    expect(apply).not.toMatch(/\bfetch\(/)
    expect(readFileSync('lib/inventory/raayonitMirrorProtocol.ts', 'utf8')).not.toMatch(/\bfetch\(/)
  })
  it('the receiving route never imports a sender function', () => {
    const route = readFileSync('app/api/admin/raayonit/mirror/route.ts', 'utf8')
    expect(route).not.toMatch(/sendMirror|mirrorCards|mirrorChanges|mirrorDeletes|mirrorSyncResult|reconcileWithPeer/)
  })
})

describe('configuration', () => {
  it('is off without a secret or a peer, so the admin degrades gracefully', () => {
    expect(mirrorConfig({})).toBeNull()
    expect(mirrorConfig({ RAAYONIT_MIRROR_SECRET: SECRET })).toBeNull()
    expect(mirrorConfig({ RAAYONIT_MIRROR_SECRET: 'short', RAAYONIT_MIRROR_PEER_URL: 'https://x.io' })).toBeNull()
    expect(mirrorConfig({ RAAYONIT_MIRROR_SECRET: SECRET, RAAYONIT_MIRROR_PEER_URL: 'https://x.io/' })).toMatchObject({ peerUrl: 'https://x.io', bypass: null })
  })
  it('sendMirror is a no-op when unconfigured and never throws', async () => {
    expect(await sendMirror({} as never, [{ type: 'pullChanges' }], 'live', { config: null })).toEqual({ ok: true, skipped: true })
  })
})

describe('sourceKey addressing and the protected fields', () => {
  it('a card is known by its sourceKey, or by archivedSourceKey once archived; a superseded duplicate has none', () => {
    expect(canonicalKey({ sourceKey: 'raayonit:l-1' })).toBe('raayonit:l-1')
    expect(canonicalKey({ sourceKey: 'retired:abc', archivedSourceKey: 'raayonit:l-1' })).toBe('raayonit:l-1')
    expect(canonicalKey({ sourceKey: 'retired:abc' })).toBeNull()
  })
  it('only allowlisted fields cross: never a pool, stock counters, expiry or the display flag', () => {
    const card = { title: 't', branches: [], published: true, poolId: 'P', claimedCount: 9, totalQuantity: 5, expiryDate: 1, isBestseller: true, raayonitDisplay: true, orders: [] }
    const sent = { ...pickFields(card, CARD_CONTENT_FIELDS), ...pickFields(card, CARD_STATE_FIELDS) }
    expect(Object.keys(sent).sort()).toEqual(['branches', 'published', 'title'])
    for (const f of ['poolId', 'claimedCount', 'totalQuantity', 'expiryDate', 'isBestseller', 'variants']) { expect(CARD_CONTENT_FIELDS).not.toContain(f); expect(CARD_STATE_FIELDS).not.toContain(f) }
  })
  it('writes only the Raayonit collections, never the money or member ones', () => {
    for (const bad of ['orders', 'vouchers', 'couponPools', 'inventoryVouchers', 'members', 'users']) expect(MIRROR_WRITE_COLLECTIONS as readonly string[]).not.toContain(bad)
    expect(MIRROR_NEVER).toEqual(expect.arrayContaining(['inventoryVouchers', 'couponPools', 'orders', 'vouchers', 'members', 'raayonitDisplay']))
    const apply = readFileSync('lib/inventory/raayonitMirrorApply.ts', 'utf8')
    for (const bad of ['inventoryVouchers', "collection('orders')", "collection('vouchers')", "collection('members')", "collection('users')", 'raayonitDisplay']) expect(apply).not.toContain(bad)
  })
  it('timestamps survive the wire', () => {
    const t = Timestamp.fromMillis(1234567)
    const back = decode(JSON.parse(JSON.stringify(encode({ a: { at: t }, b: [t] })))) as { a: { at: Timestamp }; b: Timestamp[] }
    expect(back.a.at.toMillis()).toBe(1234567)
    expect(back.b[0]!.toMillis()).toBe(1234567)
  })
  it('the card hash ignores the other project\'s own retired id', () => {
    expect(cardHash({ title: 'a', sourceKey: 'retired:x' })).toBe(cardHash({ title: 'a', sourceKey: 'retired:y' }))
    expect(cardHash({ title: 'a' })).not.toBe(cardHash({ title: 'b' }))
  })
})

describe('newest wins, PROD wins ties and unstamped cards on reconcile', () => {
  it('live decisions: the newer stamp wins, an unstamped target loses', () => {
    expect(senderWins('dev', 'live', 200, 100)).toBe(true)
    expect(senderWins('dev', 'live', 100, 200)).toBe(false)
    expect(senderWins('dev', 'live', 100, 0)).toBe(true)
  })
  it('reconcile: newer wins; on a tie or an unstamped target PROD wins', () => {
    expect(senderWins('dev', 'reconcile', 300, 200)).toBe(true)
    expect(senderWins('prod', 'reconcile', 100, 200)).toBe(false)
    expect(senderWins('prod', 'reconcile', 0, 0)).toBe(true)
    expect(senderWins('dev', 'reconcile', 0, 0)).toBe(false)
    expect(senderWins('dev', 'reconcile', 5, 5)).toBe(false)
  })
})

// A small Firestore for the applier: offers and businessChanges, equality queries.
function fakeDb(seed: Record<string, Record<string, Record<string, unknown>>>) {
  const store = new Map(Object.entries(seed).map(([c, docs]) => [c, new Map(Object.entries(docs))]))
  const col = (name: string) => {
    const docs = () => store.get(name) ?? store.set(name, new Map()).get(name)!
    const snap = (id: string) => ({ id, exists: docs().has(id), data: () => docs().get(id), ref: ref(id) })
    const ref = (id: string): { id: string; get: () => Promise<unknown>; update: (d: Record<string, unknown>) => Promise<void>; set: (d: Record<string, unknown>) => Promise<void>; create: (d: Record<string, unknown>) => Promise<void>; delete: () => Promise<void> } => ({
      id, get: async () => snap(id),
      update: async (d) => { const cur = { ...(docs().get(id) ?? {}) }; for (const [k, v] of Object.entries(d)) { if (v && typeof v === 'object' && (v as { constructor?: { name?: string } }).constructor?.name === 'DeleteTransform') delete cur[k]; else cur[k] = v } docs().set(id, cur) },
      set: async (d) => { docs().set(id, d) }, create: async (d) => { if (docs().has(id)) throw new Error('exists'); docs().set(id, d) }, delete: async () => { docs().delete(id) },
    })
    let n = 0
    return {
      doc: (id?: string) => ref(id ?? `auto-${++n}`),
      where: (f: string, _op: string, v: unknown) => ({ get: async () => ({ empty: ![...docs()].some(([, d]) => d[f] === v), size: [...docs()].filter(([, d]) => d[f] === v).length, docs: [...docs()].filter(([, d]) => d[f] === v).map(([id]) => snap(id)) }), limit: () => ({ get: async () => ({ empty: ![...docs()].some(([, d]) => d[f] === v) }) }) }),
    }
  }
  return { db: { collection: col } as never, store }
}

describe('applying a mirrored card', () => {
  const live = { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:l-1', title: 'A', published: true, poolId: 'DEV-POOL', claimedCount: 7, raayonitMirrorAt: 100 }
  it('a state op finds the card by sourceKey (not id), keeps its pool and counters, and stamps it', async () => {
    const { db, store } = fakeDb({ offers: { 'dev-id-1': { ...live } } })
    const r = await applyMirrorOps(db, { from: 'prod', mode: 'live', ops: [{ type: 'card.state', key: 'raayonit:l-1', at: 200, set: { published: false, poolId: 'PROD-POOL', claimedCount: 0 }, unset: [] }] })
    expect(r.applied).toBe(1)
    expect(store.get('offers')!.get('dev-id-1')).toMatchObject({ published: false, poolId: 'DEV-POOL', claimedCount: 7, raayonitMirrorAt: 200 })
  })
  it('an older op does not overwrite a newer local decision', async () => {
    const { db, store } = fakeDb({ offers: { x: { ...live, raayonitMirrorAt: 500 } } })
    const r = await applyMirrorOps(db, { from: 'prod', mode: 'live', ops: [{ type: 'card.state', key: 'raayonit:l-1', at: 200, set: { published: false }, unset: [] }] })
    expect(r.applied).toBe(0)
    expect(store.get('offers')!.get('x')!.published).toBe(true)
  })
  it('an archived card is found by its archivedSourceKey and a restore brings it back', async () => {
    const { db, store } = fakeDb({ offers: { old: { fulfillmentType: 'raayonit_pool', sourceKey: 'retired:old', archivedSourceKey: 'raayonit:l-9', archivedReason: 'removed_from_raayonit_catalog', published: false } } })
    expect((await findCard(db, 'raayonit:l-9'))?.id).toBe('old')
    await applyMirrorOps(db, { from: 'dev', mode: 'live', ops: [{ type: 'card.state', key: 'raayonit:l-9', at: 300, set: { published: true, sourceKey: 'raayonit:l-9' }, unset: ['archivedReason', 'archivedSourceKey'] }] })
    const d = store.get('offers')!.get('old')!
    expect(d).toMatchObject({ published: true, sourceKey: 'raayonit:l-9' })
    expect(d.archivedReason).toBeUndefined()
  })
  it('a delete never removes a live card or a card an order points at', async () => {
    const { db, store } = fakeDb({ offers: { live: { ...live }, sold: { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:l-2', published: false } }, orders: { o: { offerId: 'sold' } } })
    const r = await applyMirrorOps(db, { from: 'prod', mode: 'live', ops: [{ type: 'card.delete', key: 'raayonit:l-1', at: 900 }, { type: 'card.delete', key: 'raayonit:l-2', at: 900 }] })
    expect(r.applied).toBe(0)
    expect(store.get('offers')!.size).toBe(2)
  })
  it('a card that is not a Raayonit card is never touched', async () => {
    const { db, store } = fakeDb({ offers: { other: { fulfillmentType: 'standard', sourceKey: 'raayonit:l-5', published: true } } })
    const r = await applyMirrorOps(db, { from: 'prod', mode: 'live', ops: [{ type: 'card.state', key: 'raayonit:l-5', at: 9, set: { published: false }, unset: [] }] })
    expect(r.applied).toBe(0)
    expect(store.get('offers')!.get('other')!.published).toBe(true)
  })
  it('a decision on a change is found by its key and hash when the ids differ', async () => {
    const { db, store } = fakeDb({ businessChanges: { 'dev-doc': { supplierId: 'raayonit', kind: 'branches_removed', key: 'raayonit:l-1', contentHash: 'h1', status: 'pending' } } })
    const r = await applyMirrorOps(db, { from: 'prod', mode: 'live', ops: [{ type: 'change.decision', id: 'prod-doc', kind: 'branches_removed', changeKey: 'raayonit:l-1', contentHash: 'h1', status: 'dismissed', at: 1000 }] })
    expect(r.applied).toBe(1)
    expect(store.get('businessChanges')!.get('dev-doc')).toMatchObject({ status: 'dismissed' })
  })
})

describe('a deleted business that Raayonit lists again', () => {
  const entry: LiveEntry = { key: 'l-77', nameHe: 'הדרל\'ה', nameEn: 'Hadarla', source: 'listing' }
  const card = (o: Partial<ExistingCard>): ExistingCard => ({ id: 'c1', sourceKey: 'retired:c1', brandName: 'הדרל\'ה', published: false, pending: false, ...o })
  it('is revived whether an admin approved its removal or the sync retired it', () => {
    expect(diffCatalog([entry], [card({ archivedReason: 'removed_from_raayonit_catalog', archivedSourceKey: 'raayonit:l-77' })]).reactivated.map((r) => r.card.id)).toEqual(['c1'])
    expect(diffCatalog([entry], [card({ retiredReason: 'not in the Raayonit catalogue', archivedSourceKey: 'raayonit:l-77' })]).reactivated.map((r) => r.card.id)).toEqual(['c1'])
    // retired by an older sync that did not keep the key: found by its name
    expect(diffCatalog([entry], [card({ retiredReason: 'not in the Raayonit catalogue' })]).reactivated.map((r) => r.card.id)).toEqual(['c1'])
  })
  it('is never duplicated as a new business', () => {
    expect(diffCatalog([entry], [card({ retiredReason: 'not in the Raayonit catalogue' })]).added).toEqual([])
  })
  it('a replaced duplicate or a partner an admin rejected is not revived', () => {
    expect(diffCatalog([entry], [card({ retiredReason: 'not in the Raayonit catalogue', superseded: true })]).reactivated).toEqual([])
    expect(diffCatalog([entry], [card({ archivedReason: 'removed_from_raayonit_catalog', archivedSourceKey: 'raayonit:l-77', rejected: true })]).reactivated).toEqual([])
  })
  it('stays suppressed while Raayonit does not list it (not re-flagged as removed)', () => {
    const d = diffCatalog([{ key: 'other', nameHe: 'אחר', nameEn: 'Other', source: 'listing' }], [card({ retiredReason: 'not in the Raayonit catalogue', archivedSourceKey: 'raayonit:l-77' })])
    expect(d.removed).toEqual([])
    expect(d.reactivated).toEqual([])
  })
  it('the sync records the revival as already decided and the daily sync reads the live page without a cache', () => {
    const sync = readFileSync('lib/inventory/raayonitDailySync.ts', 'utf8')
    expect(sync).toContain("cache: 'no-store'")
    expect(sync).toContain('autoDecided: revivedKeys.has(b.key)')
    expect(sync).toContain("decide: (b) => (kinds.get(b.key) === 'known' ? { published: true, pending: false } : { published: false, pending: true })")
  })
  it('an auto-decided change is stored as approved, not waiting for a review', async () => {
    const store = new MemoryFirestore()
    await recordBusinessChanges(store.db as never, '2026-11-30', [{ kind: 'added', key: 'l-77', nameHe: 'x', autoDecided: true }])
    expect(Object.values(store.list('businessChanges'))[0]).toMatchObject({ status: 'approved', decidedBy: 'auto-revive' })
    // History, not a decision: it takes no open lock.
    expect(store.list('businessChangesOpen')).toEqual({})
  })
})

describe('outbox retry', () => {
  function outboxDb() {
    const docs = new Map<string, Record<string, unknown>>()
    let n = 0
    const col = (name: string) => ({
      add: async (d: Record<string, unknown>) => { docs.set(`${name}/${++n}`, d); return { id: String(n) } },
      doc: (id: string) => ({ set: async () => undefined }),
      where: (f: string, op: string, v: unknown) => ({ limit: () => ({ get: async () => ({ docs: [...docs].filter(([k, d]) => k.startsWith(name) && (op === '<=' ? Number(d[f]) <= Number(v) : d[f] === v)).map(([k, d]) => ({ data: () => d, ref: { delete: async () => { docs.delete(k) }, update: async (u: Record<string, unknown>) => { docs.set(k, { ...d, ...u }) } } })) }) }), get: async () => ({ size: [...docs].filter(([k, d]) => k.startsWith(name) && d[f] === v).length }) }),
    })
    return { db: { collection: col } as never, docs }
  }
  const cfg = mirrorConfig({ RAAYONIT_MIRROR_SECRET: SECRET, RAAYONIT_MIRROR_PEER_URL: 'https://peer.example' })
  it('an unreachable peer never blocks: the ops are queued with a retry time', async () => {
    const { db, docs } = outboxDb()
    const down = vi.fn(async () => { throw new Error('ECONNREFUSED') })
    const r = await sendMirror(db, [{ type: 'pullChanges' }], 'live', { config: cfg, fetcher: down as never, now: () => 1000 })
    expect(r).toMatchObject({ ok: false, queued: 1 })
    expect([...docs.values()].find((d) => d.attempts === 1)).toMatchObject({ nextAt: 61_000, dead: false })
  })
  it('the cron resends what is due, deletes it once delivered, and backs off on another failure', async () => {
    const { db, docs } = outboxDb()
    await sendMirror(db, [{ type: 'pullChanges' }], 'live', { config: cfg, fetcher: (async () => { throw new Error('down') }) as never, now: () => 1000 })
    const ok = vi.fn(async () => new Response(JSON.stringify({ ok: true, errors: [] }), { status: 200 }))
    expect(await drainOutbox(db, { config: cfg, fetcher: ok as never, now: () => 500 })).toEqual({ sent: 0, failed: 0 })
    expect(await drainOutbox(db, { config: cfg, fetcher: ok as never, now: () => 70_000 })).toEqual({ sent: 1, failed: 0 })
    expect([...docs.keys()].filter((k) => k.startsWith('raayonit_mirror_outbox'))).toHaveLength(0)
  })
})

describe('admin pills and scroll reveal', () => {
  const files = readdirSync('components/admin/inventory').filter((f) => f.endsWith('.tsx')).map((f) => `components/admin/inventory/${f}`)
  it('no count badge uses a margin on its bdi (it flips in Hebrew); the parent has a gap', () => {
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/<bdi[^>]*className="[^"]*\b(ms|me|ml|mr)-/)
    expect(readFileSync('components/admin/inventory/InventoryTabs.tsx', 'utf8')).toMatch(/shrink-0 items-center gap-1\.5 whitespace-nowrap/)
    expect(readFileSync('components/admin/inventory/BusinessesTab.tsx', 'utf8')).toMatch(/justify-center gap-1\.5 whitespace-nowrap/)
  })
  it('tabs, filters, details, accordions and expanded diffs scroll what they reveal into view', () => {
    expect(readFileSync('app/admin/inventory/page.tsx', 'utf8')).toContain("scrollRevealIntoView(panelRef.current, 'top')")
    for (const f of ['PendingReviewTab', 'StockTab']) expect(readFileSync(`components/admin/inventory/${f}.tsx`, 'utf8'), f).toContain('onToggle=')
    const businesses = readFileSync('components/admin/inventory/BusinessesTab.tsx', 'utf8')
    expect(businesses).toContain("scrollRevealIntoView(listRef.current, 'top')")
    expect(businesses).toContain('scrollRevealIntoView(sec)')
  })
  it('respects reduced motion and clears the sticky header', () => {
    const src = readFileSync('lib/admin/scrollReveal.ts', 'utf8')
    expect(src).toContain('prefers-reduced-motion: reduce')
    expect(src).toContain("reduced() ? 'auto' : 'smooth'")
    expect(src).toContain('STICKY_OFFSET')
  })
})
