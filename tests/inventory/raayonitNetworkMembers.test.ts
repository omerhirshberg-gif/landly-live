import { describe, expect, it, vi } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { addressWithoutTitle, isOwnName, networkStem, venueOf, withVenueTitles } from '@/lib/inventory/raayonitNetworkNames'
import { mergeNetworkMembers, networkMembership, networkOfName, networkRefs } from '@/lib/inventory/raayonitNetworkMembers'
import { diffCatalog, type ExistingCard, type LiveEntry } from '@/lib/inventory/raayonitLiveDiff'
import { coveringCards, redundantNetworkCards } from '@/lib/inventory/raayonitRedundantNetwork'
import { planStaleSettle } from '@/lib/inventory/raayonitStaleChanges'
import { classifyPrint, type PrintList } from '@/lib/inventory/raayonitPrintList'
import { parseNetworkPage, type RaayonitBrand } from '@/lib/inventory/raayonitCatalog'
import { branchDrift } from '@/lib/inventory/raayonitBranchDrift'
import { localizeBranch } from '@/lib/inventory/raayonitBranchText'
import { parseBranches } from '@/lib/offers/branches'
import type { ListingRow } from '@/lib/inventory/raayonitListing'

vi.mock('server-only', () => ({}))

// SORA SPA (Raayonit NetworkNum=263, added Dec 1 2026): a network page with eight Tel Aviv hotel spas, and the same spas in the listing as eight rows
// all titled "SORA SPA - תל אביב". It was recorded as two new businesses; it is ONE business, with the network's logo and all eight branches.
const NAME = 'SORA SPA - תל אביב'
const SPAS = [
  'מלון פיורי 41, מונטיפיורי 41, תל אביב', 'מלון אבי, אלנבי 34, תל אביב', 'מלון סבוי, גאולה 5, תל אביב', 'מלון סאם אנד בלונדי, שינקין 20, תל אביב',
  'מלון BY14, בן יהודה 14, תל אביב', 'מלון ריספשיין, בן עמי 14, תל אביב', 'ספא רוטשילד 22, תל אביב', 'מלון 1935, ברנר 5, תל אביב',
]
const PHONE = '054-7637601'
const listingRows: ListingRow[] = SPAS.map((address, i) => ({ rowId: String(500 + i), sid: String(12447 + i), sectionId: '4', regionId: '1', title: NAME, address, phone: PHONE, website: '', kosher: i === 2 }))
const listingEntries: LiveEntry[] = listingRows.map((r) => ({ key: `l-${r.sid}`, nameHe: NAME, nameEn: '', source: 'listing' }))
const network: LiveEntry = { key: '263', nameHe: 'SORA SPA', nameEn: 'SORA SPA', source: 'network' }

const networkHtml = `<div class="current"><a href="#">SORA SPA</a></div>
<table><tr><td style="width:1px;"><div><img src="https://www.raayonit.co.il/data/sora.png"></div></td><td><div>- בתיאום מראש בלבד</div></td></tr></table>
${SPAS.map((a) => `<div rtype="summary"><b>${NAME}</b><div class="address">${a}</div><div class="phones">${PHONE}</div></div>`).join('\n')}`

const card = (id: string, sourceKey: string, brandName: string, extra: Partial<ExistingCard> = {}): ExistingCard => ({ id, sourceKey, brandName, published: true, pending: false, ...extra })

describe('networkStem: "{Network} - {City}"', () => {
  it('returns the network part when the tail is a city', () => {
    expect(networkStem(NAME)).toBe('SORA SPA')
    expect(networkStem('BLEECKER Bakery - רמת גן')).toBe('BLEECKER Bakery')
    // A city our table does not list still counts when it is the row's own city.
    expect(networkStem('SORA SPA - מצפה רמון', 'מלון X, הר 1, מצפה רמון')).toBe('SORA SPA')
  })
  it('never splits a name whose tail is not a city', () => {
    for (const n of ['אצה - סושי בר', 'ניגון הנפש - עינבל ערד', 'דה קרינה - בוטיק שוקולד', 'אורכידאה תל אביב', 'SORA SPA']) expect(networkStem(n), n).toBeNull()
  })
  it('knows a network\'s own name in both forms', () => {
    expect(isOwnName(NAME, 'SORA SPA')).toBe(true)
    expect(isOwnName('sora spa', 'SORA SPA')).toBe(true)
    expect(isOwnName('מלון סבוי', 'SORA SPA')).toBe(false)
  })
})

describe('venue titles', () => {
  const branches = SPAS.map((address) => ({ name: NAME, address, phone: PHONE }))
  it('titles each repeated own-name branch by the venue it sits in, and keeps the address', () => {
    const titled = withVenueTitles('SORA SPA', branches)
    expect(titled.map((b) => b.name)).toEqual(['מלון פיורי 41', 'מלון אבי', 'מלון סבוי', 'מלון סאם אנד בלונדי', 'מלון BY14', 'מלון ריספשיין', 'ספא רוטשילד 22', 'מלון 1935'])
    expect(titled.map((b) => b.address)).toEqual(SPAS)
    expect(withVenueTitles('SORA SPA', titled)).toEqual(titled)
  })
  it('keeps a name that already tells branches apart (4Chef at two malls) and a street-first address', () => {
    const chef = [{ name: '4Chef - הרצליה', address: 'קניון ארנה, הרצליה' }, { name: '4Chef - הוד השרון', address: 'קניון שרונים, הוד השרון' }]
    expect(withVenueTitles('4Chef', chef)).toEqual(chef)
    const street = [{ name: NAME, address: 'דיזנגוף 50, תל אביב' }, { name: NAME, address: 'אלנבי 1, תל אביב' }]
    expect(withVenueTitles('SORA SPA', street)).toEqual(street)
    expect(venueOf('דיזנגוף 50, תל אביב')).toBeNull()
  })
  it('the network page parser titles them on every path that builds a network', () => {
    const brand = parseNetworkPage(networkHtml, '263', 'https://www.raayonit.co.il/data/sora.png')!
    expect(brand.nameHe).toBe('SORA SPA')
    expect(new Set(brand.branches.map((b) => b.name)).size).toBe(8)
    expect(brand.branches[0]).toMatchObject({ name: 'מלון פיורי 41', address: SPAS[0], phone: PHONE })
  })
  it('web and mobile never print the venue twice: it leaves the start of the address line', () => {
    expect(addressWithoutTitle(SPAS[2]!, 'מלון סבוי')).toBe('גאולה 5, תל אביב')
    // The title is the street itself: only the venue word goes, never the street.
    expect(addressWithoutTitle('ספא רוטשילד 22, תל אביב', 'ספא רוטשילד 22')).toBe('רוטשילד 22, תל אביב')
    // A hotel named with a number has its own street after it.
    expect(addressWithoutTitle('מלון פיורי 41, מונטיפיורי 41, תל אביב', 'מלון פיורי 41')).toBe('מונטיפיורי 41, תל אביב')
    expect(addressWithoutTitle('קניון ארנה, הרצליה', '4Chef - הרצליה')).toBe('קניון ארנה, הרצליה')
    expect(localizeBranch({ name: 'מלון סבוי', city: 'תל אביב', address: SPAS[2]! }, 'SORA SPA', 'he').address).toBe('גאולה 5, תל אביב')
    const en = localizeBranch({ name: 'מלון סבוי', city: 'תל אביב', address: SPAS[2]! }, 'SORA SPA', 'en')
    // The hotel's own name and the street's municipal spelling, never a letter-by-letter spelling ("Seboi Hotel", "5 Gaolh St").
    expect(en).toMatchObject({ name: 'Savoy Hotel', address: '5 Geula St, Tel Aviv' })
    const names = (lang: 'en' | 'ru') => SPAS.map((address) => localizeBranch({ name: address.split(',')[0]!.trim(), city: 'תל אביב', address }, 'SORA SPA', lang).name)
    expect(names('en')).toEqual(['Fiori 41 Hotel', 'ABY Hotel', 'Savoy Hotel', 'Sam & Blondi Hotel', 'BY14 Hotel', 'Hotel Reception', 'Rothschild 22 Spa', 'Hotel 1935'])
    expect(names('ru')).toContain('Отель Савой')
    expect(localizeBranch({ name: 'ספא רוטשילד 22', city: 'תל אביב', address: 'ספא רוטשילד 22, תל אביב' }, 'SORA SPA', 'en').address).toBe('22 Rothschild St, Tel Aviv')
    const [parsed] = parseBranches([{ name: 'מלון סבוי', city: 'תל אביב', address: SPAS[2], phone: PHONE }], 'SORA SPA')
    expect(parsed).toMatchObject({ name: 'מלון סבוי', address: 'גאולה 5, תל אביב' })
    expect(parsed!.i18n?.en?.name).toMatch(/Hotel/)
  })
})

describe('membership and the diff', () => {
  const hotels = [card('h1', 'raayonit:l-700', 'מלון פיורי 41', { category: 'Israel and Global Tourism' }), card('h2', 'raayonit:l-701', 'מלון 1935', { category: 'Israel and Global Tourism' })]
  it('every "{Network} - {City}" row of a network named tonight is its member', () => {
    const members = networkMembership([...listingEntries, network], networkRefs([network]), listingRows)
    expect(members.size).toBe(8)
    expect(new Set(members.values())).toEqual(new Set(['263']))
  })
  it('records ONE new business: the network, never the listing rows', () => {
    const entries = [...listingEntries, network]
    const diff = diffCatalog(entries, hotels, networkMembership(entries, networkRefs(entries), listingRows))
    expect(diff.added.map((e) => e.key)).toEqual(['263'])
    expect(diff.folded).toHaveLength(8)
  })
  it('without the membership map (the old behaviour) it was two businesses', () => {
    const diff = diffCatalog([...listingEntries, network], hotels)
    expect(diff.added.map((e) => e.nameHe).sort()).toEqual(['SORA SPA', NAME].sort())
  })
  it('once the network has a card, its listing rows count as that card: not new, and the card is never "removed"', () => {
    const sora = card('sora', 'raayonit:263', 'SORA SPA', { nameEn: 'SORA SPA' })
    const cards = [...hotels, sora]
    const members = networkMembership(listingEntries, networkRefs(listingEntries, cards), listingRows)
    const diff = diffCatalog(listingEntries, cards, members)
    expect(diff.added).toEqual([])
    expect(diff.matched).toContain('sora')
    expect(diff.removed.map((c) => c.id)).not.toContain('sora')
  })
  it('two businesses that only share a stem and a city suffix, with no network page, stay apart', () => {
    const orchid: LiveEntry[] = [{ key: 'l-1', nameHe: 'אורכידאה - אילת', nameEn: '', source: 'listing' }, { key: 'l-2', nameHe: 'אורכידאה - תל אביב', nameEn: '', source: 'listing' }]
    expect(networkMembership(orchid, networkRefs(orchid)).size).toBe(0)
    expect(diffCatalog(orchid, []).added).toHaveLength(2)
    expect(networkOfName('אורכידאה - אילת', '', [{ key: '263', nameHe: 'SORA SPA' }])).toBeNull()
  })
})

describe('merging the members into the network brand', () => {
  const base = parseNetworkPage(networkHtml, '263', 'https://www.raayonit.co.il/data/sora.png')!
  const member: RaayonitBrand = {
    key: 'l-12447', nameHe: NAME, nameEn: '', category: 'Pampering Bundles', logoUrl: '', siteUrl: 'https://sora.example', restrictions: ['לא כולל סופי שבוע'], methods: ['in_store'],
    branches: SPAS.map((address, i) => ({ name: NAME, address, phone: PHONE, city: 'תל אביב', note: i === 0 ? 'ספא בוטיק בקומת הגג' : '', ...(i === 2 ? { kosher: true } : {}) })),
  }
  const merged = mergeNetworkMembers(base, [member])
  it('keeps the network: its key, name and logo, one branch per spa', () => {
    expect(merged).toMatchObject({ key: '263', nameHe: 'SORA SPA', logoUrl: 'https://www.raayonit.co.il/data/sora.png', siteUrl: 'https://sora.example', category: 'Pampering Bundles' })
    expect(merged.branches).toHaveLength(8)
  })
  it('takes the listing rows\' kosher flag, city and each spa\'s own description, matched by address', () => {
    expect(merged.branches.find((b) => b.name === 'מלון סבוי')).toMatchObject({ kosher: true, city: 'תל אביב' })
    expect(merged.branches.find((b) => b.name === 'מלון פיורי 41')?.note).toBe('ספא בוטיק בקומת הגג')
    expect(merged.restrictions).toEqual(expect.arrayContaining(['בתיאום מראש בלבד', 'לא כולל סופי שבוע']))
    expect(mergeNetworkMembers(merged, [member])).toEqual(merged)
  })
  it('takes a member\'s "כשר למהדרין" level, keeps the stricter of two levels, and stays idempotent', () => {
    const strict: RaayonitBrand = { ...member, branches: member.branches.map((b, i) => (i === 2 ? { ...b, kosher: true, kosherLevel: 'mehadrin' as const } : i === 3 ? { ...b, kosher: true, kosherLevel: 'kosher' as const } : b)) }
    const out = mergeNetworkMembers(base, [strict])
    expect(out.branches.find((b) => b.name === 'מלון סבוי')).toMatchObject({ kosher: true, kosherLevel: 'mehadrin' })
    expect(out.branches.filter((b) => b.kosherLevel === 'kosher')).toHaveLength(1)
    const lower: RaayonitBrand = { ...member, branches: member.branches.map((b, i) => (i === 2 ? { ...b, kosher: true, kosherLevel: 'kosher' as const } : b)) }
    expect(mergeNetworkMembers(out, [lower]).branches.find((b) => b.name === 'מלון סבוי')?.kosherLevel).toBe('mehadrin')
    expect(mergeNetworkMembers(out, [strict])).toEqual(out)
  })
})

describe('the redundant-network guard keeps a spa network that sits in hotels', () => {
  const titled = withVenueTitles('SORA SPA', SPAS.map((address) => ({ name: NAME, address })))
  // Every one of the eight hotels has a card of its own: still, a spa is not the hotel it is in.
  const hotelCards = titled.map((b, i) => card(`h${i}`, `raayonit:l-${700 + i}`, b.name, { category: 'Israel and Global Tourism', branches: [{ name: b.name, address: b.address }] }))
  it('a card of another kind never covers a branch', () => {
    expect(coveringCards('263', titled, hotelCards, undefined, { nameHe: 'SORA SPA', category: 'Pampering Bundles' })).toBeNull()
    const sora = card('sora', 'raayonit:263', 'SORA SPA', { category: 'Pampering Bundles', branches: titled })
    expect(redundantNetworkCards([sora, ...hotelCards])).toEqual([])
  })
  it('the network\'s own city listing card never covers the network', () => {
    const listingCard = card('l', 'raayonit:l-12447', NAME, { branches: SPAS.map((address) => ({ name: NAME, address })) })
    const plain = SPAS.map((address) => ({ name: NAME, address }))
    expect(coveringCards('263', plain, [listingCard], undefined, { nameHe: 'SORA SPA' })).toBeNull()
  })
})

describe('the stale-change cleanup settles the duplicate already recorded on DEV', () => {
  const row = (id: string, key: string, nameHe: string, branches: { name: string; address: string }[]) => ({ id, data: { supplierId: 'raayonit', kind: 'added', key, nameHe, status: 'pending', detectedAt: Timestamp.fromMillis(1), payload: { brand: { nameHe, category: 'Pampering Bundles', branches } } } })
  const rows = [
    row('2026-12-01_added_263', '263', 'SORA SPA', SPAS.map((address) => ({ name: NAME, address }))),
    row('2026-12-01_added_l-12447', 'l-12447', NAME, [{ name: NAME, address: SPAS[0]! }]),
  ]
  it('the listing row is settled as the network\'s member; the network row stays pending', () => {
    expect(planStaleSettle(rows, [])).toEqual([{ id: '2026-12-01_added_l-12447', kind: 'added', key: 'l-12447', nameHe: NAME, reason: 'network_member' }])
  })
  it('a live network card settles it too', () => {
    expect(planStaleSettle([rows[1]!], [card('sora', 'raayonit:263', 'SORA SPA')])[0]?.reason).toBe('network_member')
  })
  it('a business with no network behind it is left for the admin', () => {
    expect(planStaleSettle([row('x', 'l-9', 'אורכידאה - אילת', [{ name: 'אורכידאה - אילת', address: 'אילת' }])], [])).toEqual([])
  })
})

describe('the print page and the drift check', () => {
  it('files the network card under the section its "{Network} - {City}" print rows sit in', () => {
    const list = { sections: [], rows: [{ name: NAME, location: 'תל אביב', phone: PHONE, category: 'spa' }] } as unknown as PrintList
    const { byKey, unmatched } = classifyPrint(list, [{ key: 'sora', nameHe: 'SORA SPA', nameEn: 'SORA SPA', network: true }])
    expect(byKey.get('sora')).toEqual(['spa'])
    expect(unmatched).toEqual([])
    // Not a network card: no stem match (a business is matched only by its own name).
    expect(classifyPrint(list, [{ key: 'x', nameHe: 'SORA SPA' }]).byKey.size).toBe(0)
  })
  it('compares all eight listing rows with the network card as one business', () => {
    const branches = withVenueTitles('SORA SPA', SPAS.map((address) => ({ name: NAME, address, phone: PHONE, kosher: false })))
    const sora = card('sora', 'raayonit:263', 'SORA SPA', { nameEn: 'SORA SPA', branches })
    const report = branchDrift({ rows: listingRows, sections: [], entries: [], suspended: [], suspendedRows: [] }, [sora])
    expect(report.brands).toHaveLength(1)
    expect(report.brands[0]).toMatchObject({ key: '263', added: [], missing: [] })
    expect(report.brands[0]!.changed).toEqual([{ address: SPAS[2], field: 'kosher', before: 'false', after: 'true' }])
  })
})

describe('a payload recorded before the venue rule', () => {
  it('is titled by venue when it is approved (finalizeCatalog runs on every brand the catalogue writes)', async () => {
    const { finalizeCatalog } = await import('@/lib/inventory/raayonitSanitize')
    const old: RaayonitBrand = { key: '263', nameHe: 'SORA SPA', nameEn: 'SORA SPA', category: 'Pampering Bundles', logoUrl: 'x', siteUrl: '', restrictions: [], methods: ['in_store'], branches: SPAS.map((address) => ({ name: NAME, address, phone: PHONE })) }
    const [done] = finalizeCatalog([old])
    expect(done!.branches.map((b) => b.name)).toContain('מלון סבוי')
    expect(new Set(done!.branches.map((b) => b.name)).size).toBe(8)
    // A listing brand is never retitled.
    const [listing] = finalizeCatalog([{ ...old, key: 'l-5' }])
    expect(listing!.branches.every((b) => b.name === NAME)).toBe(true)
  })
})
