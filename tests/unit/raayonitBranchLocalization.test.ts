import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanLatin, hebrewQuotes, splitStreetType, streetPair } from '@/lib/inventory/raayonitAddressFormat'
import { branchI18n, localizeAddress, localizeBranch, localizeBranchName } from '@/lib/inventory/raayonitBranchText'
import { localizePlace } from '@/lib/inventory/raayonitPlaceNames'
import { branchLine, cleanPlaceSnapshot, localizedBranch, parseBranches } from '@/lib/offers/branches'
import { toOfferDocument } from '@/lib/offers/offerDocument'

const AVAZI = { name: 'אווזי', city: 'תל אביב', address: 'אצ"ל 54, תל אביב' }
const AVAZI_BRAND = 'אווזי תל אביב'

describe('brand and branch names', () => {
  it('a branch listed under a short form of its brand carries the brand name in every language', () => {
    expect(localizeBranchName('אווזי', AVAZI_BRAND, 'en')).toBe('Avazi Tel Aviv')
    expect(localizeBranchName('אווזי', AVAZI_BRAND, 'fr')).toBe('Avazi Tel Aviv')
    expect(localizeBranchName('אווזי', AVAZI_BRAND, 'es')).toBe('Avazi Tel Aviv')
    expect(localizeBranchName('אווזי', AVAZI_BRAND, 'ru')).toBe('Авази Тель-Авив')
    expect(localizeBranchName('אווזי', AVAZI_BRAND, 'he')).toBe('אווזי תל אביב')
  })
  it('never spells the known brand phonetically', () => {
    for (const lang of ['en', 'ru', 'fr', 'es'] as const) expect(JSON.stringify(localizeBranch(AVAZI, AVAZI_BRAND, lang))).not.toMatch(/Aoozi|Аузи/)
  })
  it('a multi-branch chain keeps the brand name and translates the mall or city suffix', () => {
    expect(localizeBranchName('קפה נמרוד תל אביב', 'קפה נמרוד תל אביב', 'en')).toBe('Cafe Nimrod Tel Aviv')
    expect(localizeBranchName('קפה נמרוד קניון ביאליק', 'קפה נמרוד תל אביב', 'en')).not.toMatch(/[א-ת"]/)
    expect(localizePlace('קפה פולה קניון עזריאלי', 'en', 'קפה פולה')).toBe('Cafe Paula Azrieli Mall')
  })
  it('a Latin brand name is kept as written', () => {
    expect(localizeBranchName('MEXICANA ראשון לציון', 'MEXICANA', 'en')).toBe('MEXICANA Rishon LeZion')
  })
})

describe('street addresses', () => {
  it('אצ"ל 54, תל אביב in every language', () => {
    expect(localizeAddress('אצ"ל 54, תל אביב', 'en')).toBe('54 Etzel St, Tel Aviv')
    expect(localizeAddress('אצ״ל 54, תל אביב', 'en')).toBe('54 Etzel St, Tel Aviv')
    expect(localizeAddress('אצ"ל 54, תל אביב', 'ru')).toBe('ул. Эцель, 54, Тель-Авив')
    expect(localizeAddress('אצ"ל 54, תל אביב', 'fr')).toBe('54 rue Etzel, Tel Aviv')
    expect(localizeAddress('אצ"ל 54, תל אביב', 'es')).toBe('Calle Etzel 54, Tel Aviv')
    expect(localizeAddress('אצ"ל 54, תל אביב', 'he')).toBe('אצ״ל 54, תל אביב')
  })
  it('famous streets and street types', () => {
    expect(localizeAddress('שדרות רוטשילד 22, תל אביב', 'en')).toBe('22 Rothschild Blvd, Tel Aviv')
    expect(localizeAddress('דרך מנחם בגין 132, תל אביב', 'en')).toBe('132 Menachem Begin Rd, Tel Aviv')
    expect(localizeAddress('דיזנגוף 100, תל אביב', 'en')).toBe('100 Dizengoff St, Tel Aviv')
    expect(localizeAddress('אבן גבירול 30, תל אביב', 'en')).toBe('30 Ibn Gabirol St, Tel Aviv')
    expect(localizeAddress('בן גוריון 5, נתניה', 'en')).toBe('5 Ben-Gurion St, Netanya')
    expect(localizeAddress('הרצל 1, חיפה', 'en')).toBe('1 Herzl St, Haifa')
    expect(localizeAddress('אלנבי 10, תל אביב', 'en')).toBe('10 Allenby St, Tel Aviv')
    expect(localizeAddress('ויצמן 4, כפר סבא', 'en')).toBe('4 Weizmann St, Kfar Saba')
    expect(localizeAddress('סוקולוב 12, הרצליה', 'en')).toBe('12 Sokolov St, Herzliya')
    expect(localizeAddress('ז\'בוטינסקי 7, רמת גן', 'en')).toBe('7 Jabotinsky St, Ramat Gan')
    expect(localizeAddress('שדרות ויצמן 4, כפר סבא', 'ru')).toBe('бул. Вайцман, 4, Кфар-Саба')
  })
  it('a mall or venue part is not read as a street with a number', () => {
    expect(localizeAddress('קניון ביאליק, רמת גן', 'en')).toBe('Bialik Mall, Ramat Gan')
    expect(localizeAddress('קניון ביאליק, רמת גן', 'he')).toBe('קניון ביאליק, רמת גן')
  })
  it('numbers with a letter or a range stay attached', () => {
    expect(localizeAddress('הרצל 12א, חיפה', 'en')).toBe('12A Herzl St, Haifa')
    expect(localizeAddress('הרצל 10-12, חיפה', 'en')).toBe('10-12 Herzl St, Haifa')
  })
})

describe('quote clean-up', () => {
  it('turns a straight quote in a Hebrew acronym into gershayim and leaves other text alone', () => {
    expect(hebrewQuotes('אצ"ל 54')).toBe('אצ״ל 54')
    expect(hebrewQuotes('say "hi" 5')).toBe('say "hi" 5')
  })
  it('strips quotes from Latin text, including the old machine spelling', () => {
    expect(cleanLatin('Atz"l 54, Tel Aviv')).toBe('Etzel 54, Tel Aviv')
    expect(cleanLatin('Ha"Ir')).toBe('HaIr')
    expect(cleanLatin('Cafe "Nimrod"')).toBe('Cafe Nimrod')
  })
  it('exposes the street dictionary and type split', () => {
    expect(streetPair('אצ״ל')?.[0]).toBe('Etzel')
    expect(streetPair('אצ"ל')?.[0]).toBe('Etzel')
    expect(splitStreetType('שדרות רוטשילד')).toEqual({ kind: 'blvd', name: 'רוטשילד' })
    expect(splitStreetType('הרצל')).toEqual({ kind: 'st', name: 'הרצל' })
  })
  it('no localized output of a quoted acronym contains a quote', () => {
    for (const lang of ['en', 'ru', 'fr', 'es'] as const) for (const v of Object.values(branchI18n(AVAZI, AVAZI_BRAND)[lang])) expect(v).not.toMatch(/["״'׳]/)
  })
})

describe('the shared offer parser fixes a card written by an older sync', () => {
  const stale = [{ name: 'אווזי', city: 'תל אביב', address: 'אצ"ל 54, תל אביב', phone: '03-6879918', kosher: true, i18n: { en: { name: 'Aoozi', city: 'Tel Aviv', address: 'Atz"l 54, Tel Aviv' }, ru: { name: 'Аузи', city: 'Тель-Авив', address: 'Ацль 54, Тель-Авив' } } }]
  it('reads Aoozi as Avazi Tel Aviv and the street as 54 Etzel St', () => {
    const [b] = parseBranches(stale, AVAZI_BRAND)
    expect(localizedBranch(b!, 'en')).toEqual({ name: 'Avazi Tel Aviv', city: 'Tel Aviv', address: '54 Etzel St, Tel Aviv' })
    expect(localizedBranch(b!, 'he')).toEqual({ name: 'אווזי תל אביב', city: 'תל אביב', address: 'אצ״ל 54, תל אביב' })
    expect(localizedBranch(b!, 'ru').address).toBe('ул. Эцель, 54, Тель-Авив')
    expect(branchLine(b!, 'en')).toBe('Avazi Tel Aviv — 54 Etzel St, Tel Aviv')
    expect(b!.phone).toBe('03-6879918')
    expect(b!.kosher).toBe(true)
  })
  it('toOfferDocument passes the brand name through, and cleans a single-venue address', () => {
    const offer = toOfferDocument('o1', { brandName: AVAZI_BRAND, fulfillmentType: 'raayonit_pool', branches: stale, address: { placeId: 'raayonit:l-1', formatted: { he: 'אצ"ל 54, תל אביב', en: 'Atz"l 54, Tel Aviv' }, short: { he: 'אצ"ל 54, תל אביב', en: 'Atz"l 54, Tel Aviv' } } })
    expect(localizedBranch(offer.branches![0]!, 'en').name).toBe('Avazi Tel Aviv')
    expect(offer.address?.formatted.en).toBe('54 Etzel St, Tel Aviv')
    expect(offer.address?.formatted.he).toBe('אצ״ל 54, תל אביב')
  })
  it('leaves a place that is not a Raayonit venue, and a branch with no Hebrew text, as stored', () => {
    const place = { placeId: 'ChIJxyz', formatted: { he: 'אצ"ל 54', en: 'Etzel 54' }, short: {} }
    expect(cleanPlaceSnapshot(place)).toBe(place)
    expect(parseBranches([{ name: 'Dizengoff', city: 'TLV', address: 'x', phone: '', kosher: false }])[0]).toMatchObject({ name: 'Dizengoff', city: 'TLV', address: 'x' })
  })
})

describe('wiring', () => {
  it('the catalogue sync writes branches and venue addresses through the shared localizer', () => {
    const sync = readFileSync('lib/inventory/raayonitCatalogSync.ts', 'utf8')
    expect(sync).toContain('branchI18n(')
    expect(sync).toContain('localizeAddress(')
    expect(sync).not.toMatch(/localizePlace\(b\.name, l, brand\.nameHe\)/)
  })
  it('the cleanup script is dry by default and refuses production', () => {
    const s = readFileSync('scripts/fix-raayonit-branch-labels.mts', 'utf8')
    expect(s).toContain("includes('--live')")
    expect(s).toContain("projectId === 'landly-dev'")
    expect(s).toContain('--allow-prod')
    expect(s.indexOf("if (!live) {")).toBeLessThan(s.indexOf('batch.commit()'))
  })
  it('the web and native branch cards read the same shared helper and isolate phones', () => {
    expect(readFileSync('components/offers/BranchStrip.tsx', 'utf8')).toContain('<bdi key={p.href} dir="ltr"')
    expect(readFileSync('landly-mobile/src/components/BranchStrip.tsx', 'utf8')).toContain("from '@shared/offers/branches'")
    expect(readFileSync('landly-mobile/src/components/BranchStrip.tsx', 'utf8')).toContain('<AppText key={p.href} ltr')
  })
})
