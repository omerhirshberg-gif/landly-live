import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Timestamp } from 'firebase-admin/firestore'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { publicOfferData } from '@/lib/offers/availability'
import { officialBrandName } from '@/lib/inventory/raayonitBrandNames'
import { knownCategory } from '@/lib/inventory/raayonitCatalog'
import { bundledCatalog, type SnapshotBrand } from '@/lib/inventory/raayonitCatalogSync'
import { changeProblem, jerusalemClock, pageProblem, runDailySync, type DailySyncDeps } from '@/lib/inventory/raayonitDailySync'
import { classifyAdded, diffCatalog, parseLiveDirectory, type LiveEntry } from '@/lib/inventory/raayonitLiveDiff'
import { parsePrintList } from '@/lib/inventory/raayonitPrintList'
import { planPrintReconcile, reconCardOf } from '@/lib/inventory/raayonitPrintReconcile'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'

// The daily diff against a real capture of the live directory page (tests/fixtures/raayonit-253.html, VoucherNum=253), with the
// stored cards built from the bundled catalogue: today's page and that catalogue agree, so every case below is one deliberate change.

const HTML = readFileSync(fileURLToPath(new URL('../fixtures/raayonit-253.html', import.meta.url)), 'utf8')
// The print capture predates two brands of the bundled catalogue (and of the live capture); they are added to it as rows of the section of "mood",
// so the print page and the live page agree and the sync has nothing to hide.
const printRow = (name: string, where: string, phone: string) => `<tr><td class="grid_cell" style="font-weight:bold;"><div style=" padding-right:13px;">${name}&nbsp;</div></td><td class="grid_cell" style="padding-right:10px;">${where}&nbsp;</td><td class="grid_cell" dir="ltr" style="text-align:center;">${phone}&nbsp;</td></tr>`
const PRINT_RAW = readFileSync(fileURLToPath(new URL('../fixtures/raayonitPrintList.html', import.meta.url)), 'utf8')
const PRINT_AT = PRINT_RAW.indexOf('</tr>', PRINT_RAW.indexOf('050-6007368&nbsp;</td>')) + '</tr>'.length
// The print page with these extra businesses listed (the two above, and whatever a case adds: the print page is what says a business is still listed).
const printWith = (names: readonly string[] = []): string => `${PRINT_RAW.slice(0, PRINT_AT)}${printRow('ADAM HOTELS', 'אילת', '08-6300000')}${printRow('Torta Loca', 'תל אביב', '03-5000000')}${names.map((n, i) => printRow(n, 'תל אביב', `03-6${String(i).padStart(6, '0')}`)).join('')}${PRINT_RAW.slice(PRINT_AT)}`
const PRINT_HTML = printWith()

type Doc = Record<string, unknown>
class FakeDb {
  collections = new Map<string, Map<string, Doc>>()
  writes: { op: 'set' | 'update' | 'delete'; path: string; data?: Doc }[] = []
  private col(name: string) { if (!this.collections.has(name)) this.collections.set(name, new Map()); return this.collections.get(name)! }
  seed(name: string, id: string, data: Doc) { this.col(name).set(id, data) }
  doc(name: string, id: string) { return this.col(name).get(id) }
  offerWrites() { return this.writes.filter((w) => w.path.startsWith('offers/')) }
  changes() { return [...this.col('businessChanges')].map(([id, d]) => ({ id, ...d }) as { id: string; kind: string; status: string; key: string; nameHe: string; before: unknown; payload: Record<string, unknown> }) }
  private ref(name: string, id: string) {
    return { id, path: `${name}/${id}`, get: async () => { const d = this.col(name).get(id); return { id, exists: !!d, data: () => d, ref: this.ref(name, id) } }, create: async (d: Doc) => { if (this.col(name).has(id)) throw new Error('exists'); this.writes.push({ op: 'set', path: `${name}/${id}`, data: d }); this.col(name).set(id, d) }, set: async (d: Doc) => { this.writes.push({ op: 'set', path: `${name}/${id}`, data: d }); this.col(name).set(id, d) }, update: async (d: Doc) => { this.writes.push({ op: 'update', path: `${name}/${id}`, data: d }); this.col(name).set(id, { ...this.col(name).get(id), ...d }) }, delete: async () => { this.writes.push({ op: 'delete', path: `${name}/${id}` }); this.col(name).delete(id) } }
  }
  collection(name: string) {
    const self = this
    const query = (filters: [string, unknown][]) => ({
      where(field: string, _op: string, value: unknown) { return query([...filters, [field, value]]) },
      orderBy() { return query(filters) },
      limit() { return query(filters) },
      async get() {
        const docs = [...self.col(name)].filter(([, d]) => filters.every(([f, v]) => d[f] === v)).map(([id, d]) => ({ id, data: () => d, ref: self.ref(name, id) }))
        return { docs }
      },
    })
    let n = 0
    return { ...query([]), doc: (id?: string) => self.ref(name, id ?? `auto${++n}${self.col(name).size}`) }
  }
  async getAll(...refs: { get: () => Promise<unknown> }[]) { return Promise.all(refs.map((r) => r.get())) }
  batch() {
    const ops: (() => Promise<void>)[] = []
    return {
      set: (ref: { set: (d: Doc) => Promise<void> }, d: Doc) => { ops.push(() => ref.set(d)) },
      update: (ref: { update: (d: Doc) => Promise<void> }, d: Doc) => { ops.push(() => ref.update(d)) },
      commit: async () => { for (const op of ops) await op() },
    }
  }
  async runTransaction<T>(fn: (tx: { get: (r: { path: string }) => Promise<{ exists: boolean; data: () => Doc | undefined }>; set: (r: { path: string }, d: Doc) => void }) => Promise<T>): Promise<T> {
    return fn({
      get: async (r) => { const [c, id] = r.path.split('/') as [string, string]; const d = this.doc(c, id); return { exists: !!d, data: () => d } },
      set: (r, d) => { const [c, id] = r.path.split('/') as [string, string]; this.writes.push({ op: 'set', path: r.path, data: d }); this.col(c).set(id, d) },
    })
  }
}

const dbOf = (fake: FakeDb) => fake as unknown as Parameters<typeof runDailySync>[0]
const BRANDS = finalizeCatalog(bundledCatalog())
// The sync also files every card under the Raayonit sections the print page lists it in; cards start already filed that way, so a run that
// changes nothing writes nothing.
const fileCards = (fake: FakeDb, print: string) => {
  const stored = fake.collections.get('offers')!
  const plan = planPrintReconcile([...stored].map(([id, d]) => reconCardOf(id, d)), parsePrintList(print))
  for (const u of plan.updates) Object.assign(stored.get(u.id)!, { ...(u.category ? { category: u.category.to } : {}), ...(u.raayonitCategory ? { raayonitCategory: u.raayonitCategory.to } : {}), ...(u.raayonitCategories ? { raayonitCategories: u.raayonitCategories.to } : {}) })
}
// A run whose print page lists these extra businesses (cards just seeded for them are filed first).
const printed = (names: readonly string[]): DailySyncDeps => { const print = printWith(names); fileCards(fake, print); return { fetcher: fetcherOf(HTML, print) } }
// SORA SPA (263) joined Raayonit on Dec 1 2026, after the saved pages these tests read, so it is never seeded as a card here.
const seedCards = (fake: FakeDb, skipAlso: (b: SnapshotBrand) => boolean = () => false) => {
  const skip = (b: SnapshotBrand) => b.key === '263' || skipAlso(b)
  fake.seed('offers', 'general', { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:general', brandName: 'תו על רב-רשתי', published: true })
  for (const b of BRANDS) if (!skip(b)) fake.seed('offers', `o-${b.key}`, { fulfillmentType: 'raayonit_pool', sourceKey: `raayonit:${b.key}`, brandName: b.nameHe, published: true })
  fileCards(fake, PRINT_HTML)
  fake.seed('couponPools', 'p100', { kind: 'shared', faceValueAgorot: 10000, priceAgorot: 8900, status: 'active' })
  fake.seed('couponPools', 'p150', { kind: 'shared', faceValueAgorot: 15000, priceAgorot: 12900, status: 'active' })
}
const reply = (html: string) => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
const fetcherOf = (page: string, print: string = PRINT_HTML): typeof fetch => (async (url: RequestInfo | URL) => (String(url).includes('SupplierVoucherInfo') ? reply('<img src="https://www.raayonit.co.il/data/x.jpg">') : String(url).includes('printPriceListVoucher') ? reply(print) : reply(page))) as typeof fetch
const NOW = new Date('2026-11-18T02:00:00Z') // 04:00 in Jerusalem (UTC+2)
const noMail: DailySyncDeps['notify'] = async () => 'none'
// A single-business listing brand that is fully known: a category rule, an official name and its own bundled image.
const KNOWN = BRANDS.find((b) => /^\d+$/.test(b.key) === false && b.key.startsWith('l-') && !b.key.startsWith('l-s') && !!b.logoFile && knownCategory(b.nameHe, b.nameEn) && officialBrandName(b.nameHe, 'en') !== null && /^\S+( \S+)?$/.test(b.nameHe) && HTML.includes(`>${b.nameHe}<`))!

let fake: FakeDb
const run = (opts: Parameters<typeof runDailySync>[1] = {}, page = HTML, deps: DailySyncDeps = {}) => runDailySync(dbOf(fake), { hotelChannels: false, ...opts }, { fetcher: fetcherOf(page), now: () => NOW, notify: noMail, ...deps })
beforeEach(() => { fake = new FakeDb(); seedCards(fake) })

describe('parsing the live directory', () => {
  it('reads every brand from the one page', () => {
    const live = parseLiveDirectory(HTML)
    expect(live.rows.length).toBeGreaterThanOrEqual(400)
    expect(live.entries.length).toBeGreaterThanOrEqual(150)
    expect(pageProblem(live, HTML)).toBeNull()
  })
})

describe('unchanged catalogue', () => {
  it('writes no offer and calls no translator', async () => {
    const translateBatch = vi.fn(async (t: string[]) => t)
    const r = await run({}, HTML, { translateBatch })
    expect(r.status).toBe('ok')
    expect(r.counts).toMatchObject({ added: 0, archived: 0, reactivated: 0, pendingReview: 0 })
    expect(r.counts.unchanged).toBeGreaterThan(200)
    expect(fake.offerWrites()).toHaveLength(0)
    expect(fake.changes()).toHaveLength(0)
    expect(translateBatch).not.toHaveBeenCalled()
    // The run log and the method snapshot are the only writes. A manual run logs under its own id, so it never overwrites the nightly report.
    expect(r.logId).toBe('2026-11-18_manual_040000')
    expect(fake.doc('raayonit_sync_logs', '2026-11-18_manual_040000')).toMatchObject({ status: 'ok' })
    expect(fake.doc('raayonit_sync_logs', '2026-11-18')).toBeUndefined()
  })
  it('the nightly (guarded) run logs under the day itself', async () => {
    const r = await run({ guarded: true })
    expect(r.logId).toBe('2026-11-18')
    expect(fake.doc('raayonit_sync_logs', '2026-11-18')).toMatchObject({ status: 'ok' })
  })
  it('a dry run writes nothing at all', async () => {
    const r = await run({ dry: true })
    expect(r.status).toBe('ok')
    expect(fake.writes).toHaveLength(0)
  })
})

describe('a brand added', () => {
  it('a known brand is only RECORDED as a pending change: nothing goes live until an admin approves', async () => {
    fake = new FakeDb(); seedCards(fake, (b) => b.key === KNOWN.key)
    const r = await run({ dry: true })
    expect(r.added.map((a) => a.nameHe)).toEqual([KNOWN.nameHe])
    expect(r.added[0]).toMatchObject({ kind: 'known', category: knownCategory(KNOWN.nameHe, KNOWN.nameEn) })
    const live = await run()
    expect(live.counts).toMatchObject({ added: 1, addedKnown: 1, pendingReview: 0 })
    expect(fake.offerWrites()).toHaveLength(0)
    expect(fake.changes()).toHaveLength(1)
    expect(fake.changes()[0]).toMatchObject({ kind: 'added', status: 'pending', key: KNOWN.key, payload: { known: true } })
  })

  it('an unknown brand is recorded for review, with nothing written to offers', async () => {
    // A business Raayonit lists under a name no rule knows, with no card of ours yet (its row is renamed; matching is by Raayonit's own key).
    fake = new FakeDb(); seedCards(fake, (b) => b.nameHe === 'קפה פולה')
    const page = HTML.replaceAll('קפה פולה', 'מסעדת הניסוי')
    const r = await runDailySync(dbOf(fake), { hotelChannels: false }, { fetcher: fetcherOf(page, printWith(['מסעדת הניסוי'])), now: () => NOW, notify: noMail })
    expect(r.counts).toMatchObject({ added: 1, addedKnown: 0, pendingReview: 1, archived: 0 })
    expect(fake.offerWrites()).toHaveLength(0)
    expect(fake.changes().find((c) => c.kind === 'added')).toMatchObject({ status: 'pending', nameHe: 'מסעדת הניסוי', payload: { known: false } })
  })
})

describe('a brand removed', () => {
  it('is recorded as a pending removal; the card stays live until an admin approves', async () => {
    fake.seed('offers', 'gone1', { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:l-99999', brandName: 'עסק שנסגר', published: true })
    const r = await run({}, HTML, printed(['עסק שנסגר']))
    expect(r.counts.archived).toBe(1)
    expect(fake.doc('offers', 'gone1')).toMatchObject({ published: true, sourceKey: 'raayonit:l-99999' })
    expect(fake.changes().find((c) => c.kind === 'removed')).toMatchObject({ status: 'pending', payload: { offerId: 'gone1' } })
    expect(fake.offerWrites()).toHaveLength(0)
  })
  it('approving it archives the card (never deletes), but only while the display flag is on', async () => {
    const { approveBusinessChange } = await import('@/lib/inventory/ledger/businessChangeApproval')
    fake.seed('offers', 'gone1', { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:l-99999', brandName: 'עסק שנסגר', published: true })
    await run({}, HTML, printed(['עסק שנסגר']))
    const id = fake.changes().find((c) => c.kind === 'removed')!.id
    await expect(approveBusinessChange(dbOf(fake) as never, id, 'admin', false)).rejects.toThrow(/switched off/)
    expect(fake.doc('offers', 'gone1')).toMatchObject({ published: true })
    expect(fake.doc('businessChangesOpen', 'removed_l-99999')).toMatchObject({ changeId: id })
    await approveBusinessChange(dbOf(fake) as never, id, 'admin', true)
    // No card is ever deleted; the only delete is the business's open lock, freed by the decision.
    expect(fake.writes.filter((w) => w.op === 'delete').map((w) => w.path)).toEqual(['businessChangesOpen/removed_l-99999'])
    expect(fake.doc('offers', 'gone1')).toMatchObject({ published: false, archivedReason: 'removed_from_raayonit_catalog', archivedSourceKey: 'raayonit:l-99999', sourceKey: 'retired:gone1' })
    expect(fake.doc('businessChanges', id)).toMatchObject({ status: 'approved', decidedBy: 'admin' })
  })
  it('records a redemption-method change from the previous snapshot', async () => {
    await run()
    const snap = fake.doc('system_config', 'raayonit_directory_snapshot')!.entries as Record<string, { nameHe: string; method: string }>
    const key = Object.keys(snap)[0]!
    snap[key] = { ...snap[key]!, method: 'phone' }
    fake.seed('raayonit_sync_logs', '2026-11-18', { status: 'dry' })
    const r = await run()
    expect(r.counts.changesRecorded).toBe(1)
    // Routine: recorded straight into the "applied automatically" log, never waiting in the review table.
    expect(fake.changes().find((c) => c.kind === 'method_changed')).toMatchObject({ key, before: 'phone', status: 'approved', decidedBy: 'auto-applied' })
  })
})

describe('a brand back after removal', () => {
  it('reactivates the same card instead of creating another', async () => {
    fake = new FakeDb(); seedCards(fake, (b) => b.key === KNOWN.key)
    fake.seed('offers', 'old1', { fulfillmentType: 'raayonit_pool', sourceKey: 'retired:old1', brandName: KNOWN.nameHe, published: false, archivedReason: 'removed_from_raayonit_catalog', archivedSourceKey: `raayonit:${KNOWN.key}` })
    const r = await run()
    expect(r.counts).toMatchObject({ added: 0, reactivated: 1 })
    expect(fake.changes().find((c) => c.kind === 'added')).toMatchObject({ payload: { reuseOfferId: 'old1' } })
  })
  it('revives it by itself from the live page: back on its canonical key, live for a known brand, recorded as already decided', async () => {
    fake = new FakeDb(); seedCards(fake, (b) => b.key === KNOWN.key)
    fake.seed('offers', 'old1', { fulfillmentType: 'raayonit_pool', sourceKey: 'retired:old1', brandName: KNOWN.nameHe, published: false, archivedReason: 'removed_from_raayonit_catalog', archivedSourceKey: `raayonit:${KNOWN.key}` })
    await run()
    expect(fake.doc('offers', 'old1')).toMatchObject({ sourceKey: `raayonit:${KNOWN.key}`, published: true, raayonitSyncPending: false })
    expect(fake.doc('offers', 'old1')!.archivedReason).not.toBe('removed_from_raayonit_catalog')
    expect(fake.changes().find((c) => c.kind === 'added')).toMatchObject({ status: 'approved', decidedBy: 'auto-revive', payload: { revived: true } })
  })
  it('also revives a card the sync itself retired (no archive reason), but never one an admin rejected', async () => {
    fake = new FakeDb(); seedCards(fake, (b) => b.key === KNOWN.key)
    fake.seed('offers', 'old2', { fulfillmentType: 'raayonit_pool', sourceKey: 'retired:old2', brandName: KNOWN.nameHe, published: false, retiredReason: 'not in the Raayonit catalogue', archivedSourceKey: `raayonit:${KNOWN.key}` })
    await run()
    expect(fake.doc('offers', 'old2')).toMatchObject({ sourceKey: `raayonit:${KNOWN.key}`, published: true })
    fake = new FakeDb(); seedCards(fake, (b) => b.key === KNOWN.key)
    fake.seed('offers', 'old3', { fulfillmentType: 'raayonit_pool', sourceKey: 'retired:old3', brandName: KNOWN.nameHe, published: false, retiredReason: 'not in the Raayonit catalogue', archivedSourceKey: `raayonit:${KNOWN.key}`, reviewRejectedAt: Timestamp.now() })
    const r = await run()
    expect(r.counts.reactivated).toBe(0)
    expect(fake.doc('offers', 'old3')).toMatchObject({ sourceKey: 'retired:old3', published: false })
  })
})

describe('a manually restored brand', () => {
  it('is not archived while Raayonit omits it, and its protection is cleared once Raayonit lists it', async () => {
    fake.seed('offers', 'gone2', { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:l-99995', brandName: 'עסק שהוחזר', published: true, restoredAt: new Date() })
    const r = await run({}, HTML, printed(['עסק שהוחזר']))
    expect(r.counts.archived).toBe(0)
    expect(fake.offerWrites()).toHaveLength(0)
    const listed = BRANDS.find((b) => b.key.startsWith('l-') && !b.key.startsWith('l-s'))!
    fake.seed('offers', `o-${listed.key}`, { fulfillmentType: 'raayonit_pool', sourceKey: `raayonit:${listed.key}`, brandName: listed.nameHe, published: true, restoredAt: new Date() })
    await run({}, HTML, printed([]))
    expect(fake.offerWrites().map((w) => w.path)).toEqual([`offers/o-${listed.key}`])
    expect(Object.keys(fake.offerWrites()[0]!.data!)).toEqual(['restoredAt', 'restoredBy'])
  })
})

describe('safety guards', () => {
  it('a truncated page aborts with no offer written', async () => {
    const r = await run({}, HTML.slice(0, 60_000))
    expect(r.status).toBe('aborted_guard')
    expect(r.abortReason).toMatch(/sections|rows|brands|תו על/)
    expect(fake.offerWrites()).toHaveLength(0)
    expect(fake.changes()).toHaveLength(0)
  })
  it('a page that is not HTML aborts', async () => {
    const r = await run({}, HTML, { fetcher: (async () => new Response('{}', { headers: { 'content-type': 'application/json' } })) as typeof fetch })
    expect(r.status).toBe('aborted_guard')
    expect(fake.offerWrites()).toHaveLength(0)
  })
  it('a failed fetch aborts', async () => {
    const r = await run({}, HTML, { fetcher: (async () => new Response('', { status: 503 })) as typeof fetch })
    expect(r.status).toBe('aborted_guard')
    expect(r.abortReason).toMatch(/could not be read/)
  })
  it('a mass-removal spike archives nothing unless forced', async () => {
    for (let i = 0; i < 30; i++) fake.seed('offers', `x${i}`, { fulfillmentType: 'raayonit_pool', sourceKey: `raayonit:l-9${i}`, brandName: `נעלם ${i}`, published: true })
    const r = await run({}, HTML, printed(Array.from({ length: 30 }, (_, i) => `נעלם ${i}`)))
    expect(r.status).toBe('aborted_guard')
    expect(r.abortReason).toMatch(/archived/)
    expect(fake.offerWrites()).toHaveLength(0)
    expect(changeProblem({ removed: new Array(2).fill({}), added: [], reactivated: [] }, 230)).toBeNull()
    const forced = await run({ force: true }, HTML, printed(Array.from({ length: 30 }, (_, i) => `נעלם ${i}`)))
    expect(forced.status).toBe('ok')
    expect(forced.counts.archived).toBe(30)
    expect(fake.offerWrites()).toHaveLength(0) // 30 pending removals, none applied
  })
  it('the day is claimed once', async () => {
    await run({ guarded: true })
    const again = await run({ guarded: true })
    expect(again.status).toBe('skipped')
    expect(again.skipped).toBe('already-ran')
  })
})

describe('Asia/Jerusalem clock', () => {
  it('is 04:00 at 02:00 UTC in winter and 01:00 UTC in summer', () => {
    expect(jerusalemClock(new Date('2026-01-15T02:00:00Z'))).toEqual({ date: '2026-01-15', hour: 4, minute: 0, second: 0 })
    expect(jerusalemClock(new Date('2026-07-15T01:00:00Z'))).toEqual({ date: '2026-07-15', hour: 4, minute: 0, second: 0 })
    expect(jerusalemClock(new Date('2026-07-15T02:00:00Z')).hour).toBe(5)
    expect(jerusalemClock(new Date('2026-01-14T22:30:00Z'))).toEqual({ date: '2026-01-15', hour: 0, minute: 30, second: 0 })
  })
})

describe('diff and classification', () => {
  it('matches a returning name through the alias table', () => {
    const live: LiveEntry[] = [{ key: 'l-max-brenner', nameHe: 'מקס ברנר', nameEn: 'Max Brenner', source: 'listing' }]
    const d = diffCatalog(live, [{ id: 'a', sourceKey: 'raayonit:35', brandName: 'MAX BRENNER', published: true, pending: false }])
    expect(d.unchanged).toBe(1)
    expect(d.added).toHaveLength(0)
    expect(d.removed).toHaveLength(0)
  })
  it('only a brand with a category rule, an official name and an image goes live by itself', () => {
    expect(classifyAdded({ nameHe: KNOWN.nameHe, nameEn: KNOWN.nameEn, hasLogo: true, hasGlossaryName: true })).toBe('known')
    expect(classifyAdded({ nameHe: KNOWN.nameHe, nameEn: KNOWN.nameEn, hasLogo: false, hasGlossaryName: true })).toBe('unknown')
    expect(classifyAdded({ nameHe: 'מסעדת הניסוי', nameEn: '', hasLogo: true, hasGlossaryName: true })).toBe('unknown')
  })
})

// SORA SPA (Dec 1 2026): a new network page (NetworkNum=263) whose eight Tel Aviv hotel spas the listing also shows as eight "SORA SPA - תל אביב"
// rows. The sync recorded two new businesses; it must record ONE, the network, with its logo and all eight spas.
describe('a new network and its own "{Network} - {City}" listing rows', () => {
  const SORA = 'SORA SPA - תל אביב'
  const SPAS = ['מלון פיורי 41, מונטיפיורי 41, תל אביב', 'מלון אבי, אלנבי 34, תל אביב', 'מלון סבוי, גאולה 5, תל אביב', 'מלון סאם אנד בלונדי, שינקין 20, תל אביב',
    'מלון BY14, בן יהודה 14, תל אביב', 'מלון ריספשיין, בן עמי 14, תל אביב', 'ספא רוטשילד 22, תל אביב', 'מלון 1935, ברנר 5, תל אביב']
  const row = (a: string, i: number) => `<div class="row supplier_item_4" id="summary_row_${9900 + i}" regid="1" stypeid="4" rtype="summary" rowid="${9900 + i}" vid="253" sid="${12447 + i}" kashrut="${i === 2 ? 1 : 0}">
    <div class="title"><b>${SORA}</b></div><div class="address phone-hide">${a}&nbsp;</div><div class="phones phone-hide">054-7637601&nbsp;</div><div class="website phone-hide"></div></div>
    <div class="details supplier_item_4" id="info_row_${9900 + i}" rtype="info"><div id="info_cont_${9900 + i}">&nbsp;</div></div>`
  const at = HTML.indexOf('<div class="row supplier_item_4"')
  const net = HTML.indexOf('<td><a href="inPage.asp?catID=3&VoucherNum=253&ShowNetworks=1&NetworkNum=25"')
  const LOGO = 'https://raayonit.blob.core.windows.net/website/VouchersImg/sora.jpg'
  const PAGE = `${HTML.slice(0, net)}<td><a href="inPage.asp?catID=3&VoucherNum=253&ShowNetworks=1&NetworkNum=263" target="_self"><img src="${LOGO}" /></a></td>${HTML.slice(net, at)}${SPAS.map(row).join('\n')}${HTML.slice(at)}`
  const NETWORK_PAGE = `<div class="current"><a href="#">SORA SPA</a></div>
    <table><tr><td style="width:1px;"><div><img src="${LOGO}"></div></td><td><div>- בתיאום מראש בלבד</div></td></tr></table>
    ${SPAS.map((a) => `<div rtype="summary"><b>${SORA}</b><div class="address">${a}</div><div class="phones">054-7637601</div></div>`).join('\n')}`
  const PANE = '<img src="https://www.raayonit.co.il/data/x.jpg"><table><tr><td style="color: #777">ספא בוטיק במלון</td></tr></table>'
  const fetcher = (print: string): typeof fetch => (async (url: RequestInfo | URL) => {
    const u = String(url)
    if (u.includes('SupplierVoucherInfo')) return reply(PANE)
    if (u.includes('printPriceListVoucher')) return reply(print)
    if (u.includes('NetworkNum=263')) return reply(NETWORK_PAGE)
    return reply(PAGE)
  }) as typeof fetch

  it('records one new business, the network, with its logo, all eight spas titled by venue, and the listing\'s kosher flag and description', async () => {
    const print = printWith([SORA]); fileCards(fake, print)
    const r = await run({}, PAGE, { fetcher: fetcher(print) })
    expect(r.status).toBe('ok')
    expect(r.added.map((a) => a.key)).toEqual(['263'])
    const added = fake.changes().filter((c) => c.kind === 'added')
    expect(added.map((c) => c.key)).toEqual(['263'])
    const brand = added[0]!.payload.brand as { nameHe: string; logoUrl: string; branches: { name: string; address: string; kosher?: boolean; note?: string; city?: string }[] }
    expect(brand.nameHe).toBe('SORA SPA')
    expect(brand.logoUrl).toBe(LOGO)
    expect(brand.branches).toHaveLength(8)
    expect(brand.branches.map((b) => b.name)).toEqual(['מלון פיורי 41', 'מלון אבי', 'מלון סבוי', 'מלון סאם אנד בלונדי', 'מלון BY14', 'מלון ריספשיין', 'ספא רוטשילד 22', 'מלון 1935'])
    expect(brand.branches.find((b) => b.name === 'מלון סבוי')).toMatchObject({ kosher: true, city: 'תל אביב' })
    expect(brand.branches.every((b) => b.note === 'ספא בוטיק במלון')).toBe(true)
  })
  it('once the network card is live, its listing rows are that card: nothing new, nothing removed', async () => {
    fake.seed('offers', 'o-263', { fulfillmentType: 'raayonit_pool', sourceKey: 'raayonit:263', brandName: 'SORA SPA', published: true, businessTranslations: { en: { businessName: 'SORA SPA' } } })
    const print = printWith([SORA]); fileCards(fake, print)
    const r = await run({}, PAGE, { fetcher: fetcher(print) })
    expect(r.status).toBe('ok')
    expect(r.counts).toMatchObject({ added: 0, archived: 0 })
    expect(fake.changes().filter((c) => c.kind === 'added' || c.kind === 'removed')).toEqual([])
  })
})
