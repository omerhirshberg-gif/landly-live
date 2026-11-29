// Dev-only, READ-ONLY: the booking channel of every Raayonit hotel / B&B. Reads Raayonit's hotels section live (the listing page, then each hotel row's
// detail pane, one request a second), reports which rows have the "הערות" box, compares it with the bundled catalogue and the cards in landly-dev, and
// cross-checks the print page's phone column. Refuses any project but landly-dev; writes nothing anywhere.
// Run: npx esbuild scripts/audit-raayonit-hotels-dev.mts --bundle --platform=node --format=esm --packages=external --alias:@=. --alias:server-only=./scripts/lib/emptyModule.mjs --alias:next/server=./scripts/lib/nextServerStub.mjs --outfile=$TMP/audit-hotels.mjs && node $TMP/audit-hotels.mjs
import { getFirestore } from 'firebase-admin/firestore'
import { initAdminForScript } from './lib/adminInit.mjs'
import { RAAYONIT_BASE, RAAYONIT_VOUCHER_NUM } from '../lib/inventory/raayonitCatalog'
import { groupListing, parseListingRows, parseListingSections, parseSupplierInfo, type SupplierInfo } from '../lib/inventory/raayonitListing'
import { finalizeCatalog } from '../lib/inventory/raayonitSanitize'
import { bundledCatalog } from '../lib/inventory/raayonitCatalogSync'
import { hotelChannelWarnings, parsePrintList, printListUrl } from '../lib/inventory/raayonitPrintList'
import { HOTEL_CATEGORY, isHotelBrand } from '../lib/inventory/raayonitHotelChannel'

const { projectId } = initAdminForScript(['--project', 'landly-dev'])
if (projectId !== 'landly-dev') { console.error(`Refusing to run against ${projectId}.`); process.exit(1) }
const UA = 'Mozilla/5.0 (compatible; GoLandlyCatalogSync)'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const get = async (url: string, init?: RequestInit) => { await wait(1000); const res = await fetch(url, { ...init, headers: { 'user-agent': UA, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000) }); if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.text() }

// 1. Live: the hotel rows and each one's pane.
const html = await get(`${RAAYONIT_BASE}inPage.asp?catID=3&VoucherNum=${RAAYONIT_VOUCHER_NUM}`)
const sections = parseListingSections(html)
const rows = parseListingRows(html).filter((r) => r.sectionId === '78')
const infos = new Map<string, SupplierInfo>()
for (const row of rows) {
  try { infos.set(row.sid, parseSupplierInfo(await get(`${RAAYONIT_BASE}SupplierVoucherInfo.asp`, { method: 'POST', body: new URLSearchParams({ rid: row.rowId, vid: String(RAAYONIT_VOUCHER_NUM), sid: row.sid }), headers: { 'content-type': 'application/x-www-form-urlencoded' } })) ) } catch (e) { console.warn('pane failed', row.title, String(e)) }
}
const live = finalizeCatalog(groupListing(rows, sections, infos).brands).filter(isHotelBrand)
const print = parsePrintList(await get(printListUrl()))

// 2. The bundled catalogue and landly-dev.
const bundled = new Map(finalizeCatalog(bundledCatalog()).filter(isHotelBrand).map((b) => [b.key, b]))
const db = getFirestore()
const cards = (await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()).docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) })).filter((c) => /^raayonit:[^:]+$/.test(c.sourceKey ?? '') && c.category === HOTEL_CATEGORY)
const HE = /[֐-׿]/
const cardOf = (key: string) => cards.find((c) => c.sourceKey === `raayonit:${key}`)

const report = live.map((b) => {
  const card = cardOf(b.key)
  const stored = card?.bookingChannel ?? null
  const fromBundle = bundled.get(b.key)?.bookingChannel ?? null
  const terms = ['en', 'ru', 'fr', 'es'].map((l) => card?.translations?.fields?.[l]?.redemptionTerms?.text)
  const needsTerms = !!card?.redemptionTerms
  return {
    brand: b.nameHe, rows: b.branches.length,
    channel: b.bookingChannel, perBranch: b.branches.map((x) => x.bookingChannel).join('/'),
    bundled: fromBundle, devCard: stored,
    drift: [fromBundle && fromBundle !== b.bookingChannel ? 'bundled≠live' : '', card && stored !== b.bookingChannel ? 'dev card stale' : '', !card ? 'no dev card' : ''].filter(Boolean).join(','),
    termsTranslated: needsTerms ? terms.every((t) => t && !HE.test(t)) : null,
  }
})
const by = (c: string) => report.filter((r) => r.channel === c).map((r) => r.brand)
console.log(JSON.stringify({ project: projectId, liveHotelRows: rows.length, panesRead: infos.size, brands: report.length, raayonit: by('raayonit').length, direct: by('direct').length, mixed: by('mixed').length }, null, 1))
console.log('RAAYONIT CALL CENTRE:', by('raayonit').join(' | '))
console.log('DIRECT WITH VENUE   :', by('direct').join(' | '))
console.log('MIXED               :', by('mixed').join(' | ') || '(none)')
console.log('DRIFT / GAPS        :'); for (const r of report.filter((x) => x.drift || x.termsTranslated === false)) console.log(' ', JSON.stringify(r))
console.log('PRINT-LIST WARNINGS :', hotelChannelWarnings(print, live).join(' | ') || '(none)')
