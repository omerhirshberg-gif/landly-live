import { describe, expect, it, vi } from 'vitest'
import { translations } from '@/lib/i18n/translations'
import { searchHome } from '@/lib/perks/homeSearch'
import type { OfferDocument } from '@/lib/firebase/offers'

vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {}, app: {} }))

const t = ((k: keyof typeof translations.en) => translations.en[k] ?? k) as never
const branch = (city: string, lat: number, lng: number) => ({ name: city, city, address: '', phone: '', kosher: false, lat, lng })
const chain = (id: string, name: string, branches: ReturnType<typeof branch>[] = []) =>
  ({ id, fulfillmentType: 'raayonit_pool', perkScope: 'single', businessName: name, title: name, category: 'Restaurants and Cafes', branches }) as unknown as OfferDocument
const direct = (id: string, name: string) => ({ id, fulfillmentType: 'standard', perkScope: 'single', businessName: name, title: name, category: 'Restaurants and Cafes' }) as unknown as OfferDocument

const tlv = chain('a', 'Cafe Aroma', [branch('Tel Aviv', 32.08, 34.78)])
const eilat = chain('b', 'Cafe Aroma Eilat', [branch('Eilat', 29.55, 34.95)])
const both = chain('c', 'Cafe Aroma Duo', [branch('Eilat', 29.55, 34.95), branch('Tel Aviv', 32.09, 34.79)])
const online = chain('d', 'Cafe Aroma Online')
const offers = [eilat, online, tlv, both, direct('x', 'Aroma Perk')]
const near = { kind: 'gps' as const, coords: { lat: 32.08, lng: 34.78 }, radiusKm: 5 as const }

describe('searchHome', () => {
  it('is null for an empty query', () => expect(searchHome(offers, '  ', null, t, 'en')).toBeNull())

  it('lists matching Raayonit businesses apart from GoLandly perks, with no location filter', () => {
    const r = searchHome(offers, 'aroma', null, t, 'en')!
    expect(r.direct.map((o) => o.id)).toEqual(['x'])
    expect(r.raayonit.map((o) => o.id).sort()).toEqual(['a', 'b', 'c', 'd'])
    expect(r.nationwide).toEqual([])
  })

  it('obeys the radius through the branch engine, nearest branch first, unmapped chains apart', () => {
    const r = searchHome(offers, 'aroma', near, t, 'en')!
    expect(r.raayonit.map((o) => o.id)).toEqual(['a', 'c'])
    expect(r.nationwide.map((o) => o.id)).toEqual(['d'])
    expect(r.raayonit.map((o) => o.id)).not.toContain('b')
  })

  it('finds a business by its Hebrew name', () => {
    const he = { ...chain('h', 'קפה ארומה', [branch('Tel Aviv', 32.08, 34.78)]) }
    expect(searchHome([he], 'ארומה', null, t, 'he')!.raayonit).toHaveLength(1)
  })
})

describe('home search copy', () => {
  it('has every key in all five languages', () => {
    for (const k of ['home_via_raayonit', 'home_search_raayonit_title', 'home_search_nationwide_title', 'home_search_browse_all', 'home_search_direct_title', 'home_search_empty'] as const)
      for (const l of ['en', 'he', 'ru', 'fr', 'es'] as const) expect(translations[l][k], `${l}.${k}`).toBeTruthy()
  })
})
