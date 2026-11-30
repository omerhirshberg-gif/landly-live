import { describe, expect, it } from 'vitest'
import { cityInText, resolveBranchPlace } from '@/lib/branchPlace'
import { matchesLocation, nearestBranchLabel, nearestPlace, offerPoints, type LocationFilter } from '@/lib/perks/locationFilter'
import { distanceToNearestBranchKm, matchesRegionFilter, nearMe, offerRegions } from '@/lib/offers/raayonitRegions'
import { haversineDistanceKm } from '@/lib/geo'
import type { OfferDocument } from '@/lib/firebase/offers'

const GIVATAYIM = { lat: 32.0722, lng: 34.812 }
const branch = (name: string, address: string, extra: Record<string, unknown> = {}) => ({ name, city: '', address, phone: '', kosher: false, ...extra })
const offer = (branches: ReturnType<typeof branch>[], extra: Record<string, unknown> = {}) =>
  ({ geo: null, perkScope: 'single', branches, city: {}, isNationwide: true, fulfillmentType: 'raayonit_pool', ...extra }) as unknown as Pick<OfferDocument, 'geo' | 'perkScope' | 'branches' | 'city'>

// Holmes Place as landly-dev stores it: every branch has an empty `city`; the city is only in the address.
const holmes = offer([
  branch('הולמס פלייס חיפה', 'גרנד קניון, חיפה'),
  branch('הולמס פלייס תל אביב', 'קניון עזריאלי, תל אביב'),
  branch('הולמס פלייס גבעתיים', 'קניון גבעתיים, גבעתיים'),
  branch('הולמס פלייס מודיעין', 'עמק דותן 48, מודיעין'),
  branch('הולמס פלייס רחובות', 'דרך הים 23, רחובות'),
])
const near5: LocationFilter = { kind: 'gps', coords: GIVATAYIM, radiusKm: 5 }

describe('branch place resolution', () => {
  it('places a branch whose city field is empty by its address', () => {
    expect(resolveBranchPlace(branch('x', 'קניון גבעתיים, גבעתיים'))?.city).toBe('גבעתיים')
    expect(resolveBranchPlace(branch('x', 'הזיתים 92, גבעת שמואל'))?.city).toBe('גבעת שמואל')
    expect(resolveBranchPlace(branch('x', 'מתחם g , ראשון לציון'))?.city).toBe('ראשון לציון')
  })

  it('reads English, Russian and translated branch text', () => {
    expect(resolveBranchPlace(branch('', 'Mall Givatayim, Givatayim'))?.city).toBe('גבעתיים')
    expect(resolveBranchPlace(branch('', '', { i18n: { ru: { name: '', city: '', address: 'Торговый центр, Гиватаим' } } }))?.city).toBe('גבעתיים')
    expect(resolveBranchPlace(branch('', '', { i18n: { fr: { name: 'Holmes Place Givatayim', city: '', address: '' } } }))?.city).toBe('גבעתיים')
    expect(cityInText('Dizengoff Center, Tel Aviv')).toBe('תל אביב')
  })

  it('takes the longest city name, never a shorter one inside it', () => {
    expect(cityInText('הזיתים 92, גבעת שמואל')).toBe('גבעת שמואל')
    expect(cityInText('Givat Shmuel')).toBe('גבעת שמואל')
  })

  it('resolves a mall to its own position, not the city centre', () => {
    const mall = resolveBranchPlace(branch('', 'קניון עזריאלי, תל אביב'))!
    expect(mall.city).toBe('תל אביב')
    expect(haversineDistanceKm(mall, { lat: 32.0745, lng: 34.7921 })).toBeLessThan(0.1)
    expect(resolveBranchPlace(branch('', 'Big Galilot'))).toMatchObject({ lat: 32.1486 })
    expect(resolveBranchPlace(branch('', 'ביג גלילות'))).not.toBeNull()
    expect(resolveBranchPlace(branch('', 'דיזנגוף סנטר'))?.city).toBe('תל אביב')
    expect(resolveBranchPlace(branch('', 'קניון מלחה, ירושלים'))?.city).toBe('ירושלים')
  })

  it('never lets a mall of one city place a branch of another', () => {
    expect(resolveBranchPlace(branch('', 'עזריאלי, חיפה'))?.city).toBe('חיפה')
  })

  it('prefers a stored position and leaves an unplaceable branch out', () => {
    expect(resolveBranchPlace(branch('', 'x', { lat: 32.07, lng: 34.81 }))).toMatchObject({ lat: 32.07, lng: 34.81, city: 'גבעתיים' })
    expect(resolveBranchPlace(branch('x', 'רחוב הדוגמה 1'))).toBeNull()
  })
})

describe('multi-branch venues under a location filter (Holmes Place Givatayim)', () => {
  it('is found 5 km from Givatayim although every branch city is empty', () => {
    expect(matchesLocation(holmes, near5)).toBe(true)
    expect(nearMe([holmes], GIVATAYIM)).toHaveLength(1)
    expect(distanceToNearestBranchKm(holmes, GIVATAYIM)).toBeLessThan(1)
  })

  it('collects every branch as a point and names the nearest one', () => {
    expect(offerPoints(holmes)).toHaveLength(5)
    expect(nearestPlace(holmes, GIVATAYIM)?.city).toBe('גבעתיים')
  })

  it('names the nearest branch city and distance in every language, floored at 1 km', () => {
    const label = (lang: 'he' | 'en' | 'ru' | 'fr' | 'es') => nearestBranchLabel(holmes, near5, lang)!
    expect(label('he').city).toBe('גבעתיים')
    expect(label('en').city).toBe('Givatayim')
    expect(label('ru').city).toBe('Гиватаим')
    expect(label('fr').city).toBe('Givatayim')
    expect(label('es').city).toBe('Givatayim')
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) expect(label(lang).distance).toMatch(/1/)
    expect(nearestBranchLabel(holmes, { kind: 'area', region: 'tlv', city: null }, 'en')).toBeNull()
  })

  it('leaves a far venue out, and widens with the radius', () => {
    const haifaOnly = offer([branch('x', 'גרנד קניון, חיפה')])
    expect(matchesLocation(haifaOnly, near5)).toBe(false)
    expect(matchesLocation(haifaOnly, { ...near5, radiusKm: 25 })).toBe(false)
    const ramatGan = offer([branch('x', 'Ayalon Mall, Ramat Gan')])
    expect(matchesLocation(ramatGan, near5)).toBe(true)
  })

  it('matches a city or region picked by hand through the same branches', () => {
    expect(matchesLocation(holmes, { kind: 'area', region: null, city: 'גבעתיים' })).toBe(true)
    expect(matchesLocation(holmes, { kind: 'area', region: 'tlv', city: null })).toBe(true)
    expect(matchesLocation(offer([branch('x', 'גרנד קניון, חיפה')]), { kind: 'area', region: 'tlv', city: null })).toBe(false)
  })

  it('a picked city holds only the branches in that city, never its neighbours', () => {
    const givatayim: LocationFilter = { kind: 'area', region: null, city: 'גבעתיים' }
    expect(matchesLocation(offer([branch('x', 'רוטשילד 1, תל אביב')]), givatayim)).toBe(false)
    expect(matchesLocation(offer([branch('x', 'Ayalon Mall, Ramat Gan')]), givatayim)).toBe(false)
    expect(matchesLocation(offer([branch('x', 'הרצל 1, בני ברק')]), givatayim)).toBe(false)
    expect(matchesLocation(offer([branch('x', 'Mall Givatayim, Givatayim')]), givatayim)).toBe(true)
    // One of several branches is enough.
    expect(matchesLocation(offer([branch('x', 'רוטשילד 1, תל אביב'), branch('y', 'קניון גבעתיים, גבעתיים')]), givatayim)).toBe(true)
  })

  it('a picked region holds only branches in that region', () => {
    expect(matchesLocation(offer([branch('x', 'הרצל 1, חיפה')]), { kind: 'area', region: 'tlv', city: null })).toBe(false)
    expect(matchesLocation(offer([branch('x', 'הרצל 1, חיפה')]), { kind: 'area', region: 'north', city: null })).toBe(true)
    expect(matchesLocation(offer([branch('x', 'דרך הים 23, רחובות')]), { kind: 'area', region: 'tlv', city: null })).toBe(false)
  })

  it('places restaurants, cafes and fashion chains the same way', () => {
    for (const address of ['דיזנגוף סנטר', 'Dizengoff Center, Tel Aviv', 'ביג גלילות', 'Mall Givatayim, Givatayim', 'Kiryat Ono']) {
      expect(offerPoints(offer([branch('x', address)])).length, address).toBe(1)
    }
    const cafe = offer([branch('קפה', 'רוטשילד 1, תל אביב'), branch('קפה', 'Herzl 5, Haifa')])
    expect(offerPoints(cafe)).toHaveLength(2)
    expect([...offerRegions(cafe)].sort()).toEqual(['north', 'tlv'])
  })

  it('keeps an unmapped nationwide chain unplaced, never matched by a place', () => {
    const footLocker = offer([])
    expect(offerPoints(footLocker)).toHaveLength(0)
    expect(matchesLocation(footLocker, near5)).toBe(false)
  })

  it('feeds the region pills from the same resolver', () => {
    expect(matchesRegionFilter({ ...holmes, isNationwide: false } as never, 'center')).toBe(true)
    expect(matchesRegionFilter({ ...holmes, isNationwide: false } as never, 'north')).toBe(true)
    expect(matchesRegionFilter({ ...holmes, isNationwide: false } as never, 'jerusalem')).toBe(false)
  })
})
