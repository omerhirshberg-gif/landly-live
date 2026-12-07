import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { branchPlaceCacheSize, resolveBranchPlace } from '@/lib/branchPlace'
import { matchesLocation, nearestBranchLabel, offerPlaces, sortByLocation, type LocationFilter } from '@/lib/perks/locationFilter'

const read = (p: string) => readFileSync(p, 'utf8')
const branch = (address: string) => ({ name: 'x', city: '', address, phone: '', kosher: false })
const offer = (...addresses: string[]) => ({ geo: null, perkScope: 'single', city: {}, branches: addresses.map(branch) }) as never
const GIVATAYIM = { lat: 32.0722, lng: 34.812 }
const near: LocationFilter = { kind: 'gps', coords: GIVATAYIM, radiusKm: 5 }

describe('Near me inside the LocationSheet', () => {
  it('locates inside the sheet, shows a spinner and the 5 / 15 / 25 km pills, and does not close or apply by itself', () => {
    const native = read('landly-mobile/src/components/LocationSheet.tsx')
    expect(native).toContain('useNearMe')
    expect(native).toContain("onLocate: (coords) => setDraft((d) => ({ ...d, coords, area: null }))")
    expect(native).toContain('ActivityIndicator')
    expect(native).toContain('RADII_KM.map')
    // Only Apply commits and closes.
    expect(native.match(/onApply\(/g)).toHaveLength(1)
    const web = read('components/discover/LocationSheet.tsx')
    expect(web).toContain('LoaderCircle')
    expect(web).toContain('RADII_KM.map')
    expect(web.match(/setOrigin\(\{ coords: draft\.coords/g)).toHaveLength(1)
  })

  it('gives up on a position after 10 s with low accuracy, accepting a fix up to 5 minutes old, on both platforms', () => {
    const native = read('landly-mobile/src/lib/useNearMe.ts')
    expect(native).toContain('FIX_GUARD_MS = 10_000')
    expect(native).toContain('Accuracy.Low')
    expect(native).toContain('maxAge: FIX_MAX_AGE_MS')
    const web = read('lib/useGeolocation.ts')
    expect(web).toContain('enableHighAccuracy: false')
    expect(web).toContain('maximumAge: 5 * 60_000')
    expect(web).toContain('timeout: 10_000')
  })
})

describe('applying a place keeps the Raayonit scope', () => {
  it('only a category change or Clear all drops ?landly= / ?category=, never a location Apply, a chip or a search', () => {
    for (const path of ['landly-mobile/src/components/RaayonitTab.tsx', 'components/raayonit/RaayonitTab.tsx']) {
      const src = read(path)
      expect(src, path).toContain('if (!sameRaayonitCategories(next.categories, filters.categories)) { setScope(null); setLandly(null) }')
      // setLandly(null) appears only there, on the scope's own chip and in Clear all.
      expect(src.match(/setLandly\(null\)/g), path).toHaveLength(3)
      expect(src, path).toContain("{ key: 'scope', label: scopeLabel, onRemove: () => { setScope(null); setLandly(null) } }")
    }
    expect(read('landly-mobile/src/components/RaayonitTab.tsx')).toContain('onLocationApply={location.apply}')
  })

  it('never restores a location from storage: the remembered filters hold no position', () => {
    const memory = read('lib/offers/raayonitFilterMemory.ts')
    expect(memory).not.toContain('near')
    expect(memory).not.toContain('Coordinates')
  })

  it('does not re-render every screen when an Apply changes nothing', () => {
    expect(read('landly-mobile/src/lib/useLocationFilter.ts')).toContain('next.coords === state.coords && next.radiusKm === state.radiusKm && next.area === state.area')
  })
})

describe('cached branch resolution (Holmes Place Givatayim and other venues)', () => {
  const holmes = offer('גרנד קניון, חיפה', 'קניון עזריאלי, תל אביב', 'Mall Givatayim, Givatayim', 'עמק דותן 48, מודיעין')

  it('answers a repeated question from the cache with the same result', () => {
    const first = resolveBranchPlace(branch('קניון גבעתיים, גבעתיים'))
    const size = branchPlaceCacheSize()
    expect(resolveBranchPlace(branch('קניון גבעתיים, גבעתיים'))).toBe(first)
    expect(branchPlaceCacheSize()).toBe(size)
    expect(first?.city).toBe('גבעתיים')
  })

  it('works out an offer\'s places once, and keeps one label object while city and distance are unchanged', () => {
    expect(offerPlaces(holmes)).toBe(offerPlaces(holmes))
    expect(nearestBranchLabel(holmes, near, 'en')).toBe(nearestBranchLabel(holmes, near, 'en'))
    expect(nearestBranchLabel(holmes, near, 'en')?.city).toBe('Givatayim')
  })

  it('finds and ranks multi-branch venues of every category by their nearest branch', () => {
    const cafe = offer('רוטשילד 1, תל אביב', 'Herzl 5, Haifa')
    const restaurant = offer('Dizengoff Center, Tel Aviv')
    const fashion = offer('ביג גלילות', 'גרנד קניון, חיפה')
    const far = offer('גרנד קניון, חיפה')
    const all = [far, fashion, restaurant, cafe, holmes]
    const found = all.filter((o) => matchesLocation(o, { ...near, radiusKm: 15 }))
    expect(found).not.toContain(far)
    expect(found).toHaveLength(4)
    expect(sortByLocation(found, near)[0]).toBe(holmes)
    for (const lang of ['he', 'en', 'ru', 'fr', 'es'] as const) expect(nearestBranchLabel(holmes, near, lang)?.distance, lang).toBeTruthy()
  })
})
