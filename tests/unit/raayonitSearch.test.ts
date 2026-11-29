import { describe, expect, it } from 'vitest'
import { chainMatchesSearch } from '@/lib/offers/raayonitRegions'
import { foldSearchText, foldedIncludes } from '@/lib/perks/perksFilter'
import type { OfferDocument } from '@/lib/firebase/offers'

const t = (k: string) => k
const chain = (over: Partial<OfferDocument>): OfferDocument =>
  ({ id: 'x', title: 'תו על — X', brandName: 'X', businessName: 'X', category: 'Restaurants and Cafes', branches: [], ...over }) as unknown as OfferDocument
const hit = (o: OfferDocument, q: string, lang = 'he') => chainMatchesSearch(o, q, t as never, lang)

describe('Raayonit hub search', () => {
  const cafeCafe = chain({ id: 'cc', title: 'תו על — קפה קפה', brandName: 'קפה קפה', businessName: 'Café Café' })
  const lugano = chain({ id: 'lg', title: 'תו על — Café LUGANO', brandName: 'Café LUGANO', businessName: 'Café LUGANO' })
  const joya = chain({ id: 'jy', title: "תו על — ג'ויה", brandName: "ג'ויה", businessName: 'Joya' })
  const avaziHaifa = chain({ id: 'ah', title: 'תו על — אווזי חיפה', brandName: 'אווזי חיפה', businessName: 'Avazi Haifa', branches: [{ name: 'אווזי חיפה', address: 'החרושת 26', city: 'חיפה' } as never] })
  const avaziTlv = chain({ id: 'at', title: 'תו על — אווזי תל אביב', brandName: 'אווזי תל אביב', businessName: 'Avazi Tel Aviv', branches: [{ name: 'אווזי', address: 'אלוף 54', city: 'תל אביב' } as never] })

  it('ignores accents, case and spacing: "cafe cafe" finds Café Café and not every café', () => {
    expect(hit(cafeCafe, 'cafe cafe', 'en')).toBe(true)
    expect(hit(cafeCafe, 'CAFÉCAFÉ', 'en')).toBe(true)
    expect(hit(lugano, 'cafe cafe', 'en')).toBe(false)
    expect(hit(lugano, 'cafe', 'en')).toBe(true)
  })
  it('finds Hebrew names with or without geresh, niqqud and extra spaces', () => {
    expect(hit(joya, 'ג׳ויה')).toBe(true)
    expect(hit(joya, 'גויה')).toBe(true)
    expect(hit(joya, '  ג\'ויה ')).toBe(true)
    expect(hit(cafeCafe, 'קפהקפה')).toBe(true)
    expect(hit(cafeCafe, 'קָפֶה קפה')).toBe(true)
  })
  it('matches words in any order and finds a Hebrew brand through its English name and the other way round', () => {
    expect(hit(avaziHaifa, 'haifa avazi', 'en')).toBe(true)
    expect(hit(avaziHaifa, 'avazi', 'en')).toBe(true)
    expect(hit(avaziTlv, 'אווזי')).toBe(true)
    expect(hit(avaziTlv, 'תל אביב אווזי')).toBe(true)
  })
  it('keeps the two Avazi venues apart when the city is typed', () => {
    expect(hit(avaziHaifa, 'אווזי חיפה')).toBe(true)
    expect(hit(avaziTlv, 'אווזי חיפה')).toBe(false)
    expect(hit(avaziHaifa, 'avazi tel aviv', 'en')).toBe(false)
  })
  it('finds a Latin-named card by the Hebrew name of the Raayonit section it is filed under', () => {
    const latin = chain({ id: 'lc', title: 'תו על — CaféCafé', brandName: 'CaféCafé', businessName: 'CaféCafé', raayonitCategory: 'cafe-cafe' } as never)
    expect(hit(latin, 'קפה קפה')).toBe(true)
    expect(hit(latin, 'cafe cafe', 'en')).toBe(true)
    expect(hit(chain({ raayonitCategory: 'pizza-story' } as never), 'קפה קפה')).toBe(false)
  })
  it('folds final Hebrew letters and punctuation', () => {
    expect(foldSearchText("מזק\"ק - ג'ויה")).toBe(foldSearchText('מזקק גויה'))
    expect(foldedIncludes('Max Brenner', 'max-brenner')).toBe(true)
  })
})
