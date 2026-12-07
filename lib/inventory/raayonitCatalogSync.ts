import 'server-only'
import { dedupeTerms } from '../offers/dedupeTerms'
import { kosherCounts, kosherFields, kosherLevelOf, kosherSuffix } from '../offers/kosher'
import { cleanBrandTerms } from './raayonitTermsCleanup'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { DEFAULT_REDEMPTION_METHOD } from '@/lib/offers/redemption'
import { inferRedemption, inferRedemptionModes } from './raayonitRedemption'
import { officialBrandName } from './raayonitBrandNames'
import { localizePlace } from './raayonitPlaceNames'
import { branchI18n, localizeAddress, localizeBranch } from './raayonitBranchText'
import venueGeo from './raayonitVenueGeo.json'
import { DEFAULT_VOUCHER_VALIDITY_DAYS } from '@/lib/payments/voucherTerms'
import { offerPlaceFields } from '@/lib/geo'
import { resolveBranchPlace } from '@/lib/branchPlace'
import { buildOfferTranslations, hashSource } from '@/lib/translate/offerTranslations'
import { businessTranslationsForSave } from '@/lib/translate/translateBusinessOnSave'
import { offerTextSource, translationsForSave } from '@/lib/translate/translateOfferOnSave'
import { activeTranslator } from '@/lib/translate/cloudTranslate'
import { NAME_GLOSSARY_VERSION, protectedTranslator } from '@/lib/translate/protectNames'
import { settleDescriptions, type NoteTranslations } from './raayonitDescription'
import { hebrewOnlyDescriptionLangs, newReport, reusableTranslations, reviewedDescriptionOverrides, translateNotes } from './raayonitDescriptionTranslate'
import { parseOfferTranslations } from '@/lib/offers/offerText'
import { RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'
import { raayonitCategoryOf } from '@/lib/offers/raayonitCategories'
import categoryByKey from '@/lib/offers/raayonitCategoryByKey.json'
import { createSharedPool } from './poolAdmin'
import { translationCacheFromOffers } from './raayonitPromote'
import { finalizeCatalog } from './raayonitSanitize'
import { HOTEL_CATEGORY, withHotelChannel, withoutSectionBlurb } from './raayonitHotelChannel'
import { brandOfRow, groupListing, isSuspended, type ListingRow, type ListingSection, type SupplierInfo } from './raayonitListing'
import { POOL_COLLECTION } from './types'
import { firstPhone, normalizeWebsiteUrl } from '@/lib/offers/contact'
import { MAX_OFFER_BRANCHES } from '@/lib/offers/branches'
import { brandSourceKey, planRaayonitMigration } from './raayonitMigration'
import type { OfferVariant } from '@/lib/offers/variants'
import {
  branchLabel, indexUrl, logoFileName, networkUrl, showNetworksUrl, parseNetworkIndex, parseNetworkPage, type RaayonitBranch, type RaayonitBrand,
} from './raayonitCatalog'
import snapshot from './raayonitCatalog.snapshot.json'
import { applyCanonical, NO_IMAGE_BRAND_KEYS } from './raayonitCanonicalCatalog'

// Builds Raayonit's "תו על" offers from its catalogue: one multi-chain card plus one card per participating brand or business,
// each carrying a variant per voucher stock (100 for 89, 150 for 132, 200 for 174, created when missing). New cards are drafts
// (published: false) until an admin publishes them, unless `publish` is set (the dev seed, which also sets `purgeRetired`). Re-running updates the cards in
// place (matched by sourceKey) and never touches their published flag, counters or creation date.

/** The stocks the product sells: face value and sale price, in agorot. */
/** A branch's position, resolved offline from its city, mall or address (lib/branchPlace.ts); nothing when no known place is named. No maps API is called. */
const branchCoords = (b: { name: string; city?: string; address: string }): { lat?: number; lng?: number } => {
  const at = resolveBranchPlace(b)
  return at ? { lat: at.lat, lng: at.lng } : {}
}

export const DEFAULT_STOCKS = [
  { faceValueAgorot: 10000, priceAgorot: 8900 }, // -11%
  { faceValueAgorot: 15000, priceAgorot: 13200 }, // -12%
  { faceValueAgorot: 20000, priceAgorot: 17400 }, // -13%: the pre-selected "Best value"
] as const

export const GENERAL_BRAND_HE = 'תו על רב-רשתי'
export const GENERAL_BRAND_EN = 'Super Tav Multi-Chain'

// In Hebrew the product is "תו על"; in every other language it is "Super Tav".
const GENERAL_NAME: Record<'en' | 'ru' | 'fr' | 'es', string> = { en: 'Super Tav Multi-Chain', ru: 'Super Tav Мульти-сеть', fr: 'Super Tav Multi-enseignes', es: 'Super Tav Multicadena' }
const OTHER_LANGS = ['en', 'ru', 'fr', 'es'] as const
type Overrides = Record<string, Record<string, string>>
/** Adds the redemption steps and the fine print, written in each language, to a card's title overrides. */
function withText(base: Overrides, plan: ReturnType<typeof inferRedemption> | null, brand: { restrictions: string[] } | null | undefined, inLang: ((lang: (typeof OTHER_LANGS)[number], text: string) => string | undefined) | null): Overrides {
  const out: Overrides = {}
  for (const lang of OTHER_LANGS) {
    // The fine print is written in a language only when every line has a real translation: a half-translated block would mix Hebrew into an English page.
    const lines = inLang && brand ? brand.restrictions.map((r) => inLang(lang, r)) : []
    const terms: Record<string, string> = lines.length > 0 && lines.every(Boolean) ? { redemptionTerms: dedupeTerms(lines as string[]).map((l) => `- ${l}`).join('\n') } : {}
    out[lang] = { ...(base[lang] ?? {}), ...(plan ? { redemptionInstructions: plan.instructions[lang] } : {}), ...terms }
  }
  return out
}
/** The text a card is translated from: its new description, or, when this write does not set one, the description the card already holds. */
export function keptDescriptionSource<T extends { description: string }>(text: T, data: Record<string, unknown>, held: Record<string, unknown> | undefined): T {
  if ('description' in data || !held || typeof held.description !== 'string' || !held.description.trim()) return text
  return { ...text, description: held.description }
}
const mergeOverrides = (a: unknown, b: unknown): Overrides => Object.fromEntries(OTHER_LANGS.map((l) => [l, { ...((a as Overrides)?.[l] ?? {}), ...((b as Overrides)?.[l] ?? {}) }]))
/** The title in a non-Hebrew language: "FOX — Super Tav", or the multi-chain card's name. The value lives in the variant, not the title. */
export function titleIn(lang: (typeof OTHER_LANGS)[number], card: { general: boolean; name: string }): string {
  return card.general ? GENERAL_NAME[lang] : `${card.name} — Super Tav`
}
const titleOverrides = (card: { general: boolean; names: Partial<Record<(typeof OTHER_LANGS)[number], string>>; fallback: string }) =>
  Object.fromEntries(OTHER_LANGS.map((lang) => [lang, { title: titleIn(lang, { general: card.general, name: card.names[lang] || card.fallback }) }]))
const CHUNK = 200
/** The pause between two requests to raayonit.co.il, and the largest page accepted. */
export const MIN_REQUEST_GAP_MS = 1000
export const MAX_PAGE_CHARS = 3_000_000

export type SnapshotBrand = RaayonitBrand & { logoFile?: string; logoKind?: 'logo' | 'photo' }
export const bundledCatalog = (): SnapshotBrand[] => applyCanonical((snapshot as { brands: SnapshotBrand[] }).brands)

/** Fetches the live catalogue from Raayonit's pages (index, then each network). Falls back to nothing: the caller uses the bundled copy. */
export async function scrapeRaayonitCatalog(fetcher: typeof fetch = fetch): Promise<{ brands: SnapshotBrand[]; failed: string[] }> {
  const get = async (url: string) => {
    const res = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GoLandlyCatalogSync)' }, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = await res.text()
    if (body.length > MAX_PAGE_CHARS) throw new Error('page too large')
    return body
  }
  const list = parseNetworkIndex(await get(showNetworksUrl()))
  const brands: SnapshotBrand[] = []
  const failed: string[] = []
  const queue = [...list]
  // One request at a time, at most one per second (Raayonit's site is a third party's), and a page past the size cap is refused.
  for (let item = queue.shift(); item; item = queue.shift()) {
    await new Promise((r) => setTimeout(r, MIN_REQUEST_GAP_MS))
    try {
      const brand = parseNetworkPage(await get(networkUrl(item.key)), item.key, item.logoUrl)
      if (brand) brands.push(brand)
      else failed.push(item.key)
    } catch {
      failed.push(item.key)
    }
  }
  return { brands: brands.sort((a, b) => Number(a.key) - Number(b.key) || a.key.localeCompare(b.key)), failed }
}
export { indexUrl }

/** Translates Hebrew strings (fine print lines, branch names, cities, streets) into one language; wired to Cloud Translation by the caller. */
export type TranslateBatch = (texts: string[], lang: (typeof OTHER_LANGS)[number]) => Promise<string[]>

/** The issuer's name is sent in Latin letters: Cloud Translation reads the Hebrew "רעיונית" as the adjective "fictional". */
export const protectBrandWords = (text: string): string => text.replace(/רעיונית/g, 'Raayonit')

/**
 * Gives each distinct string its translation per language: from `cache` (lines an earlier run already translated, keyed `${lang}|${protected Hebrew}`),
 * else from the translator in batches. A string with neither stays out of the map, so the caller never presents Hebrew as a translation.
 */
export async function translateAll(strings: Iterable<string>, translateBatch: TranslateBatch | null, cache: Readonly<Record<string, string>> = {}): Promise<Record<(typeof OTHER_LANGS)[number], Map<string, string>>> {
  const unique = [...new Set([...strings].map((x) => x.trim()).filter(Boolean))]
  const out = Object.fromEntries(OTHER_LANGS.map((l) => [l, new Map<string, string>()])) as Record<(typeof OTHER_LANGS)[number], Map<string, string>>
  const HEBREW = /[\u0590-\u05FF]/
  for (const lang of OTHER_LANGS) {
    const todo: string[] = []
    for (const text of unique) {
      const hit = cache[`${lang}|${protectBrandWords(text)}`]
      if (hit && !HEBREW.test(hit)) out[lang].set(text, hit)
      else todo.push(text)
    }
    if (!translateBatch) continue
    for (let i = 0; i < todo.length; i += 100) {
      const slice = todo.slice(i, i + 100)
      const done = await translateBatch(slice.map(protectBrandWords), lang)
      slice.forEach((text, j) => { const t = done[j]?.trim(); if (t && !HEBREW.test(t)) out[lang].set(text, t) })
    }
  }
  return out
}

export interface SyncResult { untranslatedTerms?: number; stocksCreated: number; created: number; updated: number; brands: number; pools: number; retired: number; merged: number; purged?: number; archived?: number }

/**
 * Permanently removes retired Raayonit cards (the pre-unification one-per-stock "150 ₪" cards, suspended and vanished brands, every `retired:` card),
 * except one an order or a voucher still points at: that one stays, retired and unpublished, as the record of what was sold.
 */
export async function purgeRetiredRaayonitOffers(db: Firestore, ids: readonly string[]): Promise<{ purged: number; archived: number }> {
  let purged = 0
  let archived = 0
  for (let i = 0; i < ids.length; i += CHUNK) {
    const batch = db.batch()
    for (const id of ids.slice(i, i + CHUNK)) {
      const [order, voucher] = await Promise.all([
        db.collection('orders').where('offerId', '==', id).limit(1).get(),
        db.collection('vouchers').where('offerId', '==', id).limit(1).get(),
      ])
      if (order.empty && voucher.empty) { batch.delete(db.collection('offers').doc(id)); purged++ }
      else { batch.update(db.collection('offers').doc(id), { published: false, archivedForOrders: true }); archived++ }
    }
    await batch.commit()
  }
  return { purged, archived }
}

/** Every Raayonit card already retired (a `retired:` source key), for the purge. */
export async function retiredRaayonitOfferIds(db: Firestore): Promise<string[]> {
  const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
  return snap.docs.filter((d) => String(d.data().sourceKey ?? '').startsWith('retired:') && d.data().archivedForOrders !== true).map((d) => d.id)
}

/** The logo a card shows: the bundled copy on this site when we have one, else the supplier's link. */
function logoFor(brand: SnapshotBrand, origin: string): string {
  const bundled = NO_IMAGE_BRAND_KEYS.includes(brand.key) ? undefined : brand.logoFile ?? (bundledCatalog().find((b) => b.key === brand.key)?.logoFile)
  // No image of its own: the Raayonit mark, never a broken or remote link.
  return bundled ? `${origin}/images/raayonit-brands/${bundled}` : `${origin}${RAAYONIT_LOGO_PATH}`
}


/**
 * How a brand written by the daily diff goes out: live, or staged for an admin (`pending`). `reuse` maps a brand key to the id of an
 * archived card to bring back instead of creating a new one.
 */
export interface PartialSyncOptions {
  decide: (brand: SnapshotBrand) => { published: boolean; pending: boolean }
  reuse?: ReadonlyMap<string, string>
}

export async function syncRaayonitCatalog(db: Firestore, input: { brands: SnapshotBrand[]; origin: string; publish?: boolean; purgeRetired?: boolean; translateBatch?: TranslateBatch; after?: (task: () => Promise<void>) => void; partial?: PartialSyncOptions }): Promise<SyncResult> {
  // `partial` (the daily diff): only the brands passed in are written. No general card, no stock creation, no migration, and nothing is
  // retired because it is missing from `brands` (the caller decides what is gone).
  const partial = input.partial
  // 1. The stocks: create the default two when missing.
  let stocksCreated = 0
  const poolSnap = await db.collection(POOL_COLLECTION).where('kind', '==', 'shared').get()
  const hasValue = new Set(poolSnap.docs.filter((d) => d.data().status !== 'archived').map((d) => d.data().faceValueAgorot))
  for (const stock of partial ? [] : DEFAULT_STOCKS) {
    if (hasValue.has(stock.faceValueAgorot)) continue
    await createSharedPool(db, { title: `רעיונית - תו על ${stock.faceValueAgorot / 100} ₪`, faceValueAgorot: stock.faceValueAgorot, priceAgorot: stock.priceAgorot, warningThreshold: 10, unitCostAgorot: 0 })
    stocksCreated++
  }
  const pools = (await db.collection(POOL_COLLECTION).where('kind', '==', 'shared').get()).docs
    .map((d) => ({ id: d.id, ...d.data() } as { id: string; faceValueAgorot: number; priceAgorot: number; status?: string }))
    .filter((p) => p.status !== 'archived' && Number.isInteger(p.faceValueAgorot) && Number.isInteger(p.priceAgorot))

  // 2. What exists already. Cards from before variants (one per stock and brand) are merged into one per brand.
  const faceOf = new Map(pools.map((p) => [p.id, p.faceValueAgorot]))
  const foundSnap = (await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()).docs
  // Fine print an earlier run already translated is kept, so a run without a translator never wipes it.
  const termsCache = translationCacheFromOffers(foundSnap.map((d) => d.data()), protectBrandWords)
  const found = foundSnap
    .map((d) => ({ id: d.id, sourceKey: typeof d.data().sourceKey === 'string' ? (d.data().sourceKey as string) : '', faceValueAgorot: faceOf.get(d.data().poolId) ?? Math.round((Number(d.data().originalPrice) || 0) * 100) }))
    .filter((c) => c.sourceKey.startsWith('raayonit:'))
  const plan = partial ? { survivors: new Map([...planRaayonitMigration(found).survivors]), retire: [], rekey: [] } : planRaayonitMigration(found)
  for (let i = 0; i < plan.retire.length + plan.rekey.length; i += CHUNK) {
    const batch = db.batch()
    const slice = [...plan.rekey.map((r) => ({ ...r, retire: false as const, supersededBy: '' })), ...plan.retire.map((r) => ({ ...r, retire: true as const, sourceKey: '' }))].slice(i, i + CHUNK)
    for (const item of slice) {
      const ref = db.collection('offers').doc(item.id)
      if (item.retire) batch.update(ref, { published: false, raayonitSyncPending: false, pendingSince: FieldValue.delete(), sourceKey: `retired:${item.id}`, supersededBy: item.supersededBy, retiredAt: Timestamp.now() })
      else batch.update(ref, { sourceKey: item.sourceKey })
    }
    await batch.commit()
  }
  const existing = new Map<string, string>([...plan.survivors].map(([brandKey, id]) => [brandSourceKey(brandKey), id]))

  const brands = finalizeCatalog(input.brands).filter((b) => b.nameHe)
  // Fine print and branches in every language, each distinct string translated once (so no Hebrew leaks into the other locales).
  const strings: string[] = []
  for (const b of brands) strings.push(...b.restrictions)
  // No brand name is machine-translated: each comes from the glossary, and a Hebrew-letter brand without a row stops the sync.
  const unnamed = partial ? [] : brands.filter((b) => officialBrandName(b.nameHe, 'en') === null).map((b) => b.nameHe)
  if (unnamed.length) throw new Error(`Raayonit brands missing from lib/inventory/raayonitBrandNames.ts: ${unnamed.join(' | ')}`)
  const nameIn = (lang: (typeof OTHER_LANGS)[number], nameHe: string) => (nameHe === GENERAL_BRAND_HE ? GENERAL_NAME[lang] : officialBrandName(nameHe, lang) ?? nameHe)
  const tr = await translateAll(strings, input.translateBatch ?? null, termsCache)
  const inLang = (lang: (typeof OTHER_LANGS)[number], text: string) => (text ? tr[lang].get(text.trim()) : undefined)
  const untranslatedTerms = OTHER_LANGS.reduce((n, lang) => n + new Set(strings.map((x) => x.trim()).filter((x) => x && !tr[lang].has(x))).size, 0)
  if (untranslatedTerms > 0) console.warn(`Raayonit sync: ${untranslatedTerms} fine-print line(s) have no translation and stay out of the non-Hebrew pages (run with translation enabled).`)
  // The one branch's address as the card's place snapshot: "street, city" in Hebrew; the other languages from the place-name dictionary.
  const singleVenuePlace = (brand: SnapshotBrand, b: SnapshotBrand['branches'][number]) => {
    const line = (l: 'he' | (typeof OTHER_LANGS)[number]) => {
      const city = (b.city ?? '').trim()
      const addr = (b.address ?? '').trim()
      const [a, c] = l === 'he' ? [localizeAddress(addr, 'he'), localizeBranch({ name: '', city, address: '' }, undefined, 'he').city] : [localizeAddress(addr, l), localizeBranch({ name: '', city, address: '' }, undefined, l).city]
      return [a, c && a && !a.includes(c) ? c : a ? '' : c].filter(Boolean).join(', ')
    }
    const langs = ['he', ...OTHER_LANGS] as const
    const text = Object.fromEntries(langs.map((l) => [l, line(l)]).filter(([, v]) => v)) as Record<string, string>
    if (Object.keys(text).length === 0) return offerPlaceFields({})
    const cityText = Object.fromEntries(langs.map((l) => [l, localizeBranch({ name: '', city: (b.city ?? '').trim(), address: '' }, undefined, l).city]).filter(([, v]) => v)) as Record<string, string>
    const point = (venueGeo as Record<string, { lat: number; lng: number } | null>)[brand.key]
    return { location: text.he ?? '', geo: point ? { lat: point.lat, lng: point.lng } : null, city: cityText, address: { placeId: `raayonit:${brand.key}`, formatted: text, short: text } }
  }
  const writes: { ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown>; isNew: boolean; decision: { published: boolean; pending: boolean } | null; reactivate: boolean; text: ReturnType<typeof offerTextSource>; overrides: unknown; brandName: string; desc: ReturnType<typeof settleDescriptions> | null; meta: { general: boolean; face: number; price: number; nameHe: string; nameEn: string } }[] = []
  const variants: OfferVariant[] = [...pools].sort((x, y) => x.faceValueAgorot - y.faceValueAgorot).map((p) => ({ faceValueAgorot: p.faceValueAgorot, priceAgorot: p.priceAgorot, poolId: p.id }))
  const first = variants[0]
  if (first) {
    const face = first.faceValueAgorot / 100
    const price = first.priceAgorot / 100
    const cards: { key: string; brand: SnapshotBrand | null }[] = [...(partial ? [] : [{ key: 'general', brand: null }]), ...brands.map((brand) => ({ key: brand.key, brand }))]
    for (const card of cards) {
      const brand = card.brand
      const general = !brand
      const brandName = general ? GENERAL_BRAND_HE : brand.nameHe
      const title = general ? GENERAL_BRAND_HE : `תו על — ${brand.nameHe}`
      const meta = { general, face, price, nameHe: brandName, nameEn: brand?.nameEn ?? '' }
      // The venue's own paragraph(s): one text for the business when every branch row prints the same, else each branch keeps its own (lib/inventory/raayonitDescription.ts).
      const desc = brand ? settleDescriptions(brand.branches) : null
      const redemptionTerms = general ? '' : cleanBrandTerms(brand.restrictions).map((r) => `- ${r}`).join('\n')
      const plan = general ? null : inferRedemption(brand)
      const instructions = plan ? plan.instructions.he : ''
      const modes = brand && plan ? inferRedemptionModes(brand, plan) : (['online', 'in_store'] as const)
      const onlineOnly = modes.length === 1 && modes[0] === 'online'
      // A kosher branch's entry names its level (" · כשר" or " · כשר למהדרין"); the counts are both levels, and the mehadrin ones among them.
      const chains = general ? brands.map((b) => b.nameHe) : brand.branches.map((b) => `${branchLabel(b)}${kosherSuffix(kosherLevelOf(b))}`)
      const { kosherBranchCount, mehadrinBranchCount } = general ? { kosherBranchCount: 0, mehadrinBranchCount: 0 } : kosherCounts(brand.branches)
      const scopeFields = general
        ? { perkScope: 'multi_chain', universalRedemptionGuide: {
            he: 'מגיעים לאחת הרשתות או העסקים המשתתפים ומציגים או מקריאים את קוד התו בקופה. ההגבלות של כל עסק מופיעות בעמוד ההטבה שלו.',
            en: "Visit any participating chain or business and show or read out your voucher code at the till. Each one's own limits are on its perk page.",
          } }
        : { perkScope: 'single_business' }
      const ownFile = brand && !NO_IMAGE_BRAND_KEYS.includes(brand.key) ? brand.logoFile ?? bundledCatalog().find((b) => b.key === brand.key)?.logoFile : undefined
      const kind: 'logo' | 'photo' | 'fallback' = !ownFile ? 'fallback' : (brand?.logoKind ?? bundledCatalog().find((b) => b.key === brand?.key)?.logoKind ?? (ownFile.endsWith('.jpg') ? 'photo' : 'logo'))
      const sourceKey = brandSourceKey(card.key)
      const id = existing.get(sourceKey) ?? partial?.reuse?.get(card.key)
      const reactivate = !!id && !existing.has(sourceKey)
      const decision = partial && brand ? partial.decide(brand) : null
      const ref = id ? db.collection('offers').doc(id) : db.collection('offers').doc()
      const overrides = withText(titleOverrides({ general, names: brand ? Object.fromEntries(OTHER_LANGS.map((l) => [l, nameIn(l, brand.nameHe)])) : {}, fallback: brand?.nameEn || brandName }), plan, brand, inLang)
      const text = offerTextSource({ title, description: desc?.checked ? desc.description : '' }, { redemptionTerms }, { redemptionInstructions: instructions })
      const content = {
        ...scopeFields,
        brandName,
        participatingChains: [...new Set(chains)],
        chainsCount: new Set(chains).size,
        kosherBranchCount,
        mehadrinBranchCount,
        // The clean branch list (city and street for each), for the branch strip and the location filter.
        branches: general ? [] : brand.branches.slice(0, MAX_OFFER_BRANCHES).map((b, bi) => ({ name: b.name, city: b.city ?? '', address: b.address, ...branchCoords(b), phone: b.phone, ...kosherFields(kosherLevelOf(b)), ...(b.bookingChannel ? { bookingChannel: b.bookingChannel } : {}), ...(desc?.notes[bi] ? { note: desc.notes[bi] } : b.note && !desc?.checked ? { note: b.note } : {}), i18n: branchI18n({ name: b.name, city: b.city ?? '', address: b.address }, brand.nameHe) })),
        isNationwide: true,
        fulfillmentType: 'raayonit_pool',
        businessName: brandName,
        // A single-location brand carries its real address (street and city, in all five languages) so its card says where it is; a
        // multi-branch brand carries none (its branches list each one). Coordinates come from raayonitVenueGeo.json (scripts/raayonit-geo.mts, precise street hits only); the sync itself calls no maps API.
        ...(brand && brand.branches.length === 1 && !onlineOnly ? singleVenuePlace(brand, brand.branches[0]!) : offerPlaceFields({})),
        // The multi-chain card uses the shared Super Tav photo; a brand shows its own image (the Raayonit mark when it has none).
        // The brand's image is the card's one picture (imageUrl), shown whole over the ambient backdrop or edge to edge by its shape; there is
        // never a corner merchant badge (businessLogoUrl stays empty). A brand with no image keeps the small Raayonit mark ('fallback').
        businessLogoUrl: '',
        imageUrl: brand ? (kind === 'fallback' ? '' : logoFor(brand, input.origin)) : `${input.origin}/images/raayonit/super-tav-multi-chain.jpg`,
        ...(brand ? { logoKind: kind } : {}),
        title,
        // Written only when the detail panes were read; a catalogue built without them leaves the card's description as it is.
        ...(desc?.checked ? { description: desc.description } : general ? { description: '' } : {}),
        // The default (cheapest stock) variant sits in the classic fields; the member picks among `variants` on the offer page.
        originalPrice: face,
        offerPrice: price,
        poolId: first.poolId,
        variants,
        category: brand ? brand.category : 'Fashion and Shopping',
        redemptionTerms,
        redemptionMethod: plan ? plan.method : DEFAULT_REDEMPTION_METHOD,
        redemptionModes: [...modes],
        // Hotels: how the guest books. 'mixed' lists each branch's own channel in the branch strip.
        ...(brand?.bookingChannel ? { bookingChannel: brand.bookingChannel } : {}),
        redemptionInstructions: instructions,
        sourceKey,
        ...(brand ? { raayonitCategory: raayonitCategoryOf({ sourceKey, brandName: brand.nameHe }, categoryByKey as Record<string, string>) } : {}),
        source: 'raayonit-sync',
        ...(brand ? { sourceUrl: brand.siteUrl, websiteUrl: normalizeWebsiteUrl(brand.siteUrl), contactPhone: brand.branches.length === 1 ? firstPhone(brand.branches[0]!.phone)?.display ?? '' : '' } : {}),
        ...(input.publish && !partial ? { published: true } : {}),
      }
      writes.push({ ref, data: content, isNew: !id, decision, reactivate, text, overrides, brandName, desc, meta })
    }
  }

  // Cards whose brand is no longer in the catalogue (suspended, merged into another brand, or gone) leave the public catalogue.
  const wanted = new Set(writes.map((w) => (w.data as { sourceKey: string }).sourceKey))
  const gone = partial ? [] : [...existing].filter(([key]) => !wanted.has(key))
  for (let i = 0; i < gone.length; i += CHUNK) {
    const batch = db.batch()
    for (const [key, id] of gone.slice(i, i + CHUNK)) batch.update(db.collection('offers').doc(id), { published: false, raayonitSyncPending: false, pendingSince: FieldValue.delete(), sourceKey: `retired:${id}`, retiredAt: Timestamp.now(), retiredReason: 'not in the Raayonit catalogue', archivedSourceKey: key })
    await batch.commit()
  }

  // A retired card stays out of the public catalogue whatever else happens to it.
  const retiredIds = [...plan.retire.map((r) => r.id), ...gone.map(([, id]) => id)]

  let created = 0
  let updated = 0
  // What the cards hold now: their machine translations (a description is never translated twice) and, for a catalogue built without the detail panes, their branch notes.
  const current = new Map<string, Record<string, unknown>>()
  const refs = writes.filter((w) => !w.isNew).map((w) => w.ref)
  for (let i = 0; i < refs.length; i += 300) for (const snap of await db.getAll(...refs.slice(i, i + 300))) if (snap.exists) current.set(snap.id, snap.data() as Record<string, unknown>)
  for (let start = 0; start < writes.length; start += CHUNK) {
    const batch = db.batch()
    for (const w of writes.slice(start, start + CHUNK)) {
      const now = current.get(w.ref.id)
      // A write that leaves the description as it is (a catalogue built without the detail panes) translates against the description the card holds,
      // so its translations are kept rather than dropped (a Hebrew text with no translation shows Hebrew in every language).
      w.text = keptDescriptionSource(w.text, w.data, now)
      // A reviewed description (written by a person for this same Hebrew) is passed on as an override, so the save keeps it.
      const built = await buildOfferTranslations(w.text, reusableTranslations(parseOfferTranslations(now?.translations), now?.descriptionGlossaryV, now?.descriptionReviewed), mergeOverrides(w.overrides, reviewedDescriptionOverrides(now?.translations, hashSource(w.text.description))) as never, null)
      if (now && w.desc && !w.desc.checked && Array.isArray(w.data.branches)) {
        const held = new Map((Array.isArray(now.branches) ? (now.branches as { name?: string; address?: string; note?: string }[]) : []).map((b) => [`${b.name}|${b.address}`, b.note]))
        w.data.branches = (w.data.branches as { name: string; address: string }[]).map((b) => (held.get(`${b.name}|${b.address}`) ? { ...b, note: held.get(`${b.name}|${b.address}`) } : b))
      }
      if (w.isNew) {
        batch.set(w.ref, { ...w.data, createdAt: Timestamp.now(), isBestseller: false, expiryDate: null, totalQuantity: null, claimedCount: 0, validityDays: DEFAULT_VOUCHER_VALIDITY_DAYS, published: w.decision ? w.decision.published : input.publish === true, ...(w.decision ? { raayonitSyncPending: w.decision.pending, ...(w.decision.pending ? { pendingSince: Timestamp.now() } : {}) } : {}), translations: built.translations, businessTranslations: null })
        created++
      } else {
        // Bringing an archived card back: the same card (its history and vouchers stay attached), live or staged by the decision.
        const back = w.reactivate && w.decision ? { published: w.decision.published, raayonitSyncPending: w.decision.pending, ...(w.decision.pending ? { pendingSince: Timestamp.now() } : {}), archivedReason: FieldValue.delete(), archivedAt: FieldValue.delete(), archivedSourceKey: FieldValue.delete(), retiredAt: FieldValue.delete(), retiredReason: FieldValue.delete(), reactivatedAt: Timestamp.now() } : {}
        batch.update(w.ref, { ...w.data, ...back, translations: built.translations })
        updated++
      }
    }
    await batch.commit()
  }

  for (let i = 0; i < retiredIds.length; i += CHUNK) {
    const batch = db.batch()
    for (const id of retiredIds.slice(i, i + CHUNK)) batch.update(db.collection('offers').doc(id), { published: false })
    await batch.commit()
  }

  // Dev: the retired cards leave the database (the ones orders or vouchers point at are archived). Production keeps them retired until an admin removes them.
  const purge = input.purgeRetired ? await purgeRetiredRaayonitOffers(db, [...new Set([...retiredIds, ...(await retiredRaayonitOfferIds(db))])]) : null

  // 3. Machine translation (he -> en, ru, fr, es) runs after the response: the cards are already saved.
  const translate = async () => {
    for (const w of writes) {
      try {
        // Names come from the glossary in every language (never machine-translated), so these writes call no translator.
        const names = Object.fromEntries(OTHER_LANGS.map((lang) => [lang, { businessName: nameIn(lang, w.meta.nameHe) }]))
        const brand = await businessTranslationsForSave(w.brandName, null, names)
        // The venue's paragraphs are the only free text the sync translates: names in them are protected, and a text whose Hebrew did not change is never sent again.
        const held = (await w.ref.get()).data() as Record<string, unknown> | undefined
        const report = newReport()
        const translated = await translationsForSave(w.text, reusableTranslations(parseOfferTranslations(held?.translations), held?.descriptionGlossaryV, held?.descriptionReviewed), mergeOverrides(mergeOverrides(w.overrides, reviewedDescriptionOverrides(held?.translations, hashSource(w.text.description))), titleOverrides({ general: w.meta.general, names: Object.fromEntries(OTHER_LANGS.map((l) => [l, nameIn(l, w.meta.nameHe)])), fallback: w.meta.nameHe })), (t) => protectedTranslator(t, report))
        const notes = w.desc?.checked ? await translateNotes(w.desc.notes, held?.noteTranslations as NoteTranslations | undefined, activeTranslator(), report) : null
        if (report.unmapped.size > 0) console.warn('Raayonit description names not in the glossary (left in Hebrew):', [...report.unmapped].join(', '))
        // A description no language could be given (translation switched off, a name lost, an API error) is reported, never left silently in Hebrew.
        const hebrewOnly = hebrewOnlyDescriptionLangs(w.text.description, translated.ok ? translated.translations : held?.translations, hashSource(w.text.description))
        if (hebrewOnly.length > 0) console.warn(`Raayonit card ${w.ref.id} (${w.brandName}): "About the business" is still Hebrew-only in ${hebrewOnly.join(', ')}${activeTranslator() ? '' : ' (automatic translation is switched off: LANDLY_TRANSLATION_ENABLED)'}`)
        if (translated.ok) await w.ref.update({
          translations: translated.translations,
          ...(w.desc?.checked ? { descriptionGlossaryV: NAME_GLOSSARY_VERSION, noteTranslations: notes && Object.keys(notes).length > 0 ? notes : FieldValue.delete() } : {}),
          ...(brand?.ok && brand.translations ? { businessTranslations: brand.translations } : {}),
        })
      } catch (err) {
        console.error('Raayonit card translation failed', w.ref.id, err)
      }
    }
  }
  if (input.after) input.after(translate)
  return { untranslatedTerms, stocksCreated, created, updated, brands: brands.length, pools: pools.length, retired: plan.retire.length + gone.length, merged: plan.rekey.length, ...(purge ?? {}) }
}

export { logoFileName }

// ── Hotel booking channel ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A hotel card says how it is booked (`bookingChannel`: through Raayonit, directly with the venue, or per branch), and its steps and fine print
// follow. Cards written before the channel existed have none, and the daily sync only writes changes, so it never filled them: the card then
// said "By phone" while its page said "via Raayonit". `backfillHotelChannels` fills the channel in from each hotel's live "הערות" box, for
// the daily sync (every card missing one) and the one-off backfill script. Nothing else on the card is touched.

export interface HotelCard { id: string; data: Record<string, any> }
export interface HotelChannelRow { id: string; key: string; nameHe: string; channel: string; method: string; termsChanged: boolean }
export interface HotelChannelReport { hotels: number; missing: number; written: number; rows: HotelChannelRow[]; skipped: { id: string; nameHe: string; reason: string }[] }

const isBrandCard = (sourceKey: unknown): sourceKey is string => typeof sourceKey === 'string' && /^raayonit:[^:]+$/.test(sourceKey) && sourceKey !== brandSourceKey('general')

/** Every Raayonit card in our Hotels category (also one Raayonit files elsewhere, such as Leonardo), retired cards left out. */
export async function readHotelCards(db: Firestore): Promise<HotelCard[]> {
  const [byList, byOne] = await Promise.all([
    db.collection('offers').where('raayonitCategories', 'array-contains', 'hotels').get(),
    db.collection('offers').where('raayonitCategory', '==', 'hotels').get(),
  ])
  const out = new Map<string, HotelCard>()
  for (const d of [...byList.docs, ...byOne.docs]) if (isBrandCard(d.data().sourceKey)) out.set(d.id, { id: d.id, data: d.data() })
  return [...out.values()]
}

type LiveHotel = ReturnType<typeof withHotelChannel<{ restrictions: string[]; branches: RaayonitBranch[] }>>

/**
 * Each hotel card's live brand: its own listing rows (a network card, BROWN, takes its members' rows, `members`: listing key -> network key),
 * every row's detail pane read through `readPane`. A card with no live row, or with a pane that could not be read, is skipped: a missing
 * notes box would otherwise read as "book directly".
 */
export async function liveHotelBrands(
  cards: readonly HotelCard[],
  live: { rows: readonly ListingRow[]; sections: ListingSection[] },
  members: ReadonlyMap<string, string>,
  readPane: (row: ListingRow) => Promise<SupplierInfo | null>,
): Promise<Map<string, LiveHotel | { skip: string }>> {
  const out = new Map<string, LiveHotel | { skip: string }>()
  for (const card of cards) {
    const key = String(card.data.sourceKey).replace(/^raayonit:/, '')
    const keys = new Set([key, ...[...members].filter(([, net]) => net === key).map(([k]) => k)])
    let rows = live.rows.filter((r) => !isSuspended(r.title) && keys.has(brandOfRow(r).key))
    // A network card known by its number (BROWN, 227) whose hotels Raayonit lists under another name ("בראון" / "Brown Hotels"): its rows are
    // the listing brand whose English name starts with the card's own name, or whose Hebrew name is the card's.
    if (rows.length === 0 && /^\d+$/.test(key)) {
      const own = String(card.data.brandName ?? card.data.businessName ?? '').trim().toLowerCase()
      rows = own ? live.rows.filter((r) => { const b = brandOfRow(r); return !isSuspended(r.title) && (b.nameHe.trim().toLowerCase() === own || b.nameEn.trim().toLowerCase().split(/\s+/)[0] === own) }) : []
    }
    if (rows.length === 0) { out.set(card.id, { skip: 'not on the live listing' }); continue }
    const infos = new Map<string, SupplierInfo>()
    for (const row of rows) { const info = await readPane(row); if (info) infos.set(row.sid, info) }
    if (infos.size < rows.length) { out.set(card.id, { skip: `${rows.length - infos.size} of ${rows.length} detail panes could not be read` }); continue }
    const brands = groupListing([...rows], live.sections, infos).brands
    out.set(card.id, withHotelChannel({ restrictions: dedupeTerms(brands.flatMap((b) => b.restrictions)), branches: brands.flatMap((b) => b.branches) }))
  }
  return out
}

const placeOfBranch = (b: { address?: string; name?: string }) => (b.address || b.name || '').normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״,]/g, '').replace(/[\s\-–]+/g, ' ').trim()
const OTHER_TRANSLATION_LANGS = ['en', 'ru', 'fr', 'es'] as const

/**
 * The update that gives a hotel card its channel: `bookingChannel`, each stored branch's own (matched to a live row by address, else the brand's),
 * the method and the steps for that channel in every language, and the fine print without the section's page-wide blurb. Field paths for
 * `update()`; a null value deletes the field. Pure.
 */
export function hotelChannelPatch(card: HotelCard, brand: LiveHotel): Record<string, unknown> {
  const d = card.data
  const plan = inferRedemption({ nameHe: String(d.brandName ?? d.businessName ?? ''), nameEn: '', category: HOTEL_CATEGORY, restrictions: brand.restrictions, methods: [], branches: brand.branches, bookingChannel: brand.bookingChannel })
  const liveBy = new Map(brand.branches.map((b) => [placeOfBranch(b), b.bookingChannel ?? brand.own]))
  const branches = Array.isArray(d.branches) ? (d.branches as Record<string, unknown>[]).map((b) => ({ ...b, bookingChannel: liveBy.get(placeOfBranch(b as { address?: string; name?: string })) ?? brand.own })) : d.branches
  const steps = plan.instructions.he
  const patch: Record<string, unknown> = { bookingChannel: brand.bookingChannel, ...(branches ? { branches } : {}), redemptionMethod: plan.method, redemptionInstructions: steps }
  for (const lang of OTHER_TRANSLATION_LANGS) patch[`translations.fields.${lang}.redemptionInstructions`] = { text: plan.instructions[lang], sourceHash: hashSource(steps), machine: false }
  const fields = (d.translations?.fields ?? {}) as Record<string, { redemptionTerms?: { text?: string; machine?: boolean } }>
  const terms = withoutSectionBlurb(String(d.redemptionTerms ?? ''), Object.fromEntries(OTHER_TRANSLATION_LANGS.map((l) => [l, fields[l]?.redemptionTerms?.text])))
  if (terms) {
    patch.redemptionTerms = terms.he
    for (const lang of OTHER_TRANSLATION_LANGS) {
      if (!fields[lang]?.redemptionTerms) continue
      const text = terms.translated[lang]
      patch[`translations.fields.${lang}.redemptionTerms`] = text ? { text, sourceHash: hashSource(terms.he), machine: fields[lang]!.redemptionTerms!.machine !== false } : null
    }
  }
  return patch
}

/**
 * Fills in the booking channel of the hotel cards that have none (`all`: every hotel card, to refresh them), from Raayonit's live listing.
 * `dry` reads and reports only. A card that cannot be read live is reported and left as it is.
 */
export async function backfillHotelChannels(
  db: Firestore,
  input: { live: { rows: readonly ListingRow[]; sections: ListingSection[] }; members: ReadonlyMap<string, string>; readPane: (row: ListingRow) => Promise<SupplierInfo | null>; dry?: boolean; all?: boolean; cards?: readonly HotelCard[] },
): Promise<HotelChannelReport> {
  const hotels = input.cards ?? (await readHotelCards(db))
  const todo = input.all ? hotels : hotels.filter((c) => !c.data.bookingChannel)
  const report: HotelChannelReport = { hotels: hotels.length, missing: hotels.filter((c) => !c.data.bookingChannel).length, written: 0, rows: [], skipped: [] }
  if (todo.length === 0) return report
  const brands = await liveHotelBrands(todo, input.live, input.members, input.readPane)
  const writes: { ref: FirebaseFirestore.DocumentReference; patch: Record<string, unknown> }[] = []
  for (const card of todo) {
    const nameHe = String(card.data.brandName ?? card.data.businessName ?? '')
    const brand = brands.get(card.id)
    if (!brand || 'skip' in brand) { report.skipped.push({ id: card.id, nameHe, reason: brand ? brand.skip : 'not read' }); continue }
    const patch = hotelChannelPatch(card, brand)
    report.rows.push({ id: card.id, key: String(card.data.sourceKey), nameHe, channel: String(patch.bookingChannel), method: String(patch.redemptionMethod), termsChanged: 'redemptionTerms' in patch })
    writes.push({ ref: db.collection('offers').doc(card.id), patch: Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null ? FieldValue.delete() : v])) })
  }
  if (input.dry) return report
  for (let i = 0; i < writes.length; i += 300) {
    const batch = db.batch()
    for (const w of writes.slice(i, i + 300)) batch.update(w.ref, { ...w.patch, hotelChannelSetAt: Timestamp.now() })
    await batch.commit()
    report.written += writes.slice(i, i + 300).length
  }
  return report
}
