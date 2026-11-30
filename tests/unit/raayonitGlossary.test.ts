import { describe, expect, it } from 'vitest'
import { branchI18n, localizeAddress, localizeBranchName } from '@/lib/inventory/raayonitBranchText'
import { collectUnmapped, localizePlace } from '@/lib/inventory/raayonitPlaceNames'
import { parseBranches, branchLine } from '@/lib/offers/branches'
import { bundledCatalog } from '@/lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'

const SHARE = 'ShareSpa'
const MANGLED = /Irosheliim|Iroshelim|Rokeson|Bogereshob|Hetepoch|Iremiho|Goredn|Keraon|Tiateron|Nepeton|Oort|\bDn\b|Herods Herods/

describe('hotel names and addresses', () => {
  it('a Latin brand after a dash keeps its hotel name in every language', () => {
    expect(localizeBranchName('דן ירושליים - ShareSpa', SHARE, 'en')).toBe('Dan Jerusalem - ShareSpa')
    expect(localizeBranchName('רוקסון אילת - ShareSpa', SHARE, 'en')).toBe('Roxon Red Sea Eilat - ShareSpa')
    expect(localizeBranchName('הרודס תל אביב - ShareSpa', SHARE, 'en')).toBe('Herods Tel Aviv - ShareSpa')
    expect(localizeBranchName('לאונרדו גורדן ביץ תל אביב - ShareSpa', SHARE, 'fr')).toBe('Leonardo Gordon Beach Tel Aviv - ShareSpa')
    expect(localizeBranchName('סיטי טאוור רמת גן - ShareSpa', SHARE, 'es')).toBe('City Tower Ramat Gan - ShareSpa')
    expect(localizeBranchName('דן ירושליים - ShareSpa', SHARE, 'ru')).toBe('Дан Иерусалим - ShareSpa')
    expect(localizeBranchName('רוקסון אילת - ShareSpa', SHARE, 'ru')).toBe('Роксон Ред Си Эйлат - ShareSpa')
    expect(localizeBranchName('הרודס הרצליה - ShareSpa', SHARE, 'ru')).toBe('Херодс Герцлия - ShareSpa')
    expect(localizeBranchName('לאונרדו גורדן ביץ תל אביב - ShareSpa', SHARE, 'ru')).toBe('Леонардо Гордон Бич Тель-Авив - ShareSpa')
    expect(localizeBranchName('סיטי טאוור רמת גן - ShareSpa', SHARE, 'ru')).toBe('Сити Тауэр Рамат-Ган - ShareSpa')
  })
  it('a hotel address puts the venue word after the name', () => {
    expect(localizeAddress('מלון דן ירושלים, ירושלים', 'en')).toBe('Dan Jerusalem Hotel, Jerusalem')
    expect(localizeAddress('מלון רוקסון רד סי, אילת', 'en')).toBe('Roxon Red Sea Hotel, Eilat')
    expect(localizeAddress('מלון נפטון, אילת', 'en')).toBe('Neptune Hotel, Eilat')
    expect(localizeAddress('מלון וורט, אילת', 'es')).toBe('Vert Hotel, Eilat')
    expect(localizeAddress('מלון תיאטרון, ירושלים', 'fr')).toBe('Theatron Hotel, Jerusalem')
    expect(localizeAddress('מלון קראון תל אביב, תל אביב', 'en')).toBe('Crowne Plaza Tel Aviv Hotel, Tel Aviv')
    expect(localizeAddress('מלון דן ירושלים, ירושלים', 'ru')).toBe('Отель Дан Иерусалим, Иерусалим')
  })
})

describe('streets, malls and landmarks', () => {
  it('uses the municipal romanisation and puts the house number first, once', () => {
    expect(localizeAddress('בוגרשוב 25, תל אביב', 'en')).toBe('25 Bograshov St, Tel Aviv')
    expect(localizeAddress('ראול וולנברג 2 א\', תל אביב', 'en')).toBe('2A Raoul Wallenberg St, Tel Aviv')
    expect(localizeAddress('קרן היסוד 38, ירושלים', 'en')).toBe('38 Keren HaYesod St, Jerusalem')
    expect(localizeAddress('יונה הנביא 43, תל אביב', 'en')).toBe('43 Yona HaNavi St, Tel Aviv')
    expect(localizeAddress('ירמיהו 17, תל אביב', 'en')).toBe('17 Yirmiyahu St, Tel Aviv')
    expect(localizeAddress('התפוח 5, ראש פינה', 'en')).toBe('5 HaTapuach St, Rosh Pina')
    expect(localizeAddress('פאולוס השישי 51, נצרת', 'en')).toBe('51 Paul VI St, Nazareth')
    expect(localizeAddress('בוגרשוב 25, תל אביב', 'fr')).toBe('25 rue Bograshov, Tel Aviv')
    expect(localizeAddress('בוגרשוב 25, תל אביב', 'es')).toBe('Calle Bograshov 25, Tel Aviv')
    expect(localizeAddress('בוגרשוב 25, תל אביב', 'ru')).toBe('ул. Бограшов, 25, Тель-Авив')
    expect(localizeAddress('ראול וולנברג 2 א\', תל אביב', 'ru')).toBe('ул. Рауль Валленберг, 2A, Тель-Авив')
  })
  it('a corner keeps the number with the first street', () => {
    expect(localizeAddress('הלל 41 פינת בן סירא, ירושלים', 'en')).toBe('41 Hillel St, corner of Ben Sira St, Jerusalem')
  })
  it('malls, beaches, markets and districts', () => {
    expect(localizeAddress('קניון ארנה, הרצליה', 'en')).toBe('Arena Mall, Herzliya')
    expect(localizeAddress('קניון ראשונים, ראשון לציון', 'en')).toBe('Rishonim Mall, Rishon LeZion')
    expect(localizeAddress('חוף ביאנקיני, ים המלח', 'en')).toBe('Bianchini Beach, Dead Sea')
    expect(localizeAddress('עולי ציון 16, שוק הפשפשים, יפו', 'en')).toBe('16 Olei Zion St, Jaffa Flea Market, Jaffa')
    expect(localizeAddress('חוצות המפרץ, חיפה', 'en')).toBe('Hutzot HaMifrats, Haifa')
    expect(localizeAddress('קניון עזריאלי, קומה 2, רמלה', 'en')).toBe('Azrieli Mall, Floor 2, Ramla')
  })
})

describe('the whole Raayonit catalogue', () => {
  // The catalogue the way the sync stores it (sanitised), so the Raayonit page's own notes are not read as place names.
  const brands = finalizeCatalog(bundledCatalog()) as unknown as { nameHe: string; branches: { name: string; city?: string; address?: string }[] }[]
  const branches = brands.flatMap((b) => b.branches.map((x) => ({ brand: b.nameHe, base: { name: x.name ?? '', city: x.city ?? '', address: x.address ?? '' } })))
  it('has no Hebrew word left to spell phonetically', () => {
    const missing = new Set<string>()
    for (const { brand, base } of branches) for (const w of collectUnmapped(() => branchI18n(base, brand))[1]) missing.add(w)
    expect([...missing]).toEqual([])
  })
  it('never leaves Hebrew, a mangled spelling, a double space or a repeated house number in en, ru, fr or es', () => {
    for (const { brand, base } of branches) {
      const i18n = branchI18n(base, brand)
      for (const lang of ['en', 'ru', 'fr', 'es'] as const) {
        const t = i18n[lang]
        const text = `${t.name} | ${t.city} | ${t.address}`
        for (const field of [t.name, t.city, t.address]) expect(field, `${brand} ${lang}`).not.toMatch(/ {2}|,,|^\s|\s$/)
        expect(text, `${brand} ${lang}`).not.toMatch(/[א-ת]/)
        expect(text, `${brand} ${lang}`).not.toMatch(MANGLED)
        // A street part carries its house number once: "25 Bograshov St", never "25 Bograshov St 25".
        for (const part of t.address.split(/\s*,\s*/)) {
          const numbers = part.match(/(?<![\p{L}\p{N}])\d+[A-Z]?(?![\p{L}\p{N}])/gu) ?? []
          expect(new Set(numbers).size, `${brand} ${lang} ${part}`).toBe(numbers.length)
        }
      }
    }
  })
  it('reads cleanly through the shared offer parser used by web and the Expo app', () => {
    const [b] = parseBranches([{ name: 'פלאפל גבאי', city: '', address: 'בוגרשוב 25, תל אביב' }], 'פלאפל גבאי')
    expect(branchLine(b!, 'en')).toBe('Falafel Gabay — 25 Bograshov St, Tel Aviv')
    expect(branchLine(b!, 'he')).toContain('בוגרשוב 25')
  })
})

describe('localizePlace', () => {
  it('a whole text in the glossary is returned as is, a word is spelled by the dictionary first', () => {
    expect(localizePlace('בוגרשוב', 'en')).toBe('Bograshov')
    expect(localizePlace('מועדון הגולף', 'en')).toBe('HaGolf Club')
  })
})
