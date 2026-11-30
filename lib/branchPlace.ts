// Where a branch is, resolved offline from what the branch carries: no maps API, no network. Raayonit branches arrive with a street
// address ("קניון גבעתיים, גבעתיים") and often an empty `city`, so the place is read from the text itself.
// Order: stored lat/lng -> the city field -> a known mall / landmark -> the longest known city name anywhere in the address, name or
// translated text (Hebrew, English, Russian; French and Spanish use the English spelling) -> nothing. Pure; shared with the Expo app.
import { ISRAEL_CITY_COORDS, type RegionId } from './israelCities'
import { cityName } from './inventory/raayonitPlaceNames'

export interface BranchPlace {
  lat: number
  lng: number
  /** The Hebrew name of the city the branch is in ('' when only a stored position is known). */
  city: string
  region: RegionId | null
}

/** The text a branch can be placed from. `i18n` carries the translated name, city and street per language. */
export interface BranchLike {
  name?: string
  city?: string
  address?: string
  lat?: number
  lng?: number
  i18n?: Partial<Record<string, { name?: string; city?: string; address?: string }>>
}

interface Landmark { lat: number; lng: number; names: string[]; /** The city it stands in: used to tell two malls of one name apart. */ city?: string }

// Malls and landmarks Raayonit lists as the address. Positions are the venue's own (good to a few hundred metres), city centres are not.
export const LANDMARKS: readonly Landmark[] = [
  { names: ['קניון גבעתיים', 'mall givatayim', 'givatayim mall'], city: 'גבעתיים', lat: 32.0717, lng: 34.8118 },
  { names: ['קניון עזריאלי', 'עזריאלי', 'azrieli center', 'azrieli mall', 'azrieli'], city: 'תל אביב', lat: 32.0745, lng: 34.7921 },
  { names: ['דיזנגוף סנטר', 'dizengoff center'], city: 'תל אביב', lat: 32.0756, lng: 34.7745 },
  { names: ['קניון רמת אביב', 'ramat aviv mall'], city: 'תל אביב', lat: 32.1139, lng: 34.7977 },
  { names: ['סוזנה דלל', 'suzanne dellal'], city: 'תל אביב', lat: 32.0575, lng: 34.7682 },
  { names: ['נמל תל אביב', 'tel aviv port'], city: 'תל אביב', lat: 32.0975, lng: 34.7735 },
  { names: ['ביג גלילות', 'big galilot', 'galilot'], lat: 32.1486, lng: 34.8172 },
  { names: ['קניון איילון', 'ayalon mall'], city: 'רמת גן', lat: 32.0482, lng: 34.8151 },
  { names: ['קניון הזהב', 'kenyon hazahav', 'gold mall'], city: 'ראשון לציון', lat: 31.9747, lng: 34.7721 },
  { names: ['גרנד קניון', 'grand canyon', 'grand kenyon'], city: 'חיפה', lat: 32.7879, lng: 35.0103 },
  { names: ['חוצות המפרץ', 'hutzot hamifrats', 'lev hamifrats'], city: 'חיפה', lat: 32.7957, lng: 35.0529 },
  { names: ['מלחה', 'קניון מלחה', 'malha mall', 'malha'], city: 'ירושלים', lat: 31.7513, lng: 35.1881 },
  { names: ['קניון הדר', 'hadar mall'], city: 'חיפה', lat: 32.8089, lng: 34.9907 },
  { names: ['עיר ימים', 'ir yamim'], city: 'נתניה', lat: 32.2757, lng: 34.8444 },
  { names: ['קניון הנגב', 'negev mall'], city: 'באר שבע', lat: 31.2504, lng: 34.7793 },
  { names: ['גרנד קניון באר שבע', 'grand kenyon beer sheva'], city: 'באר שבע', lat: 31.2504, lng: 34.7793 },
]

const QUOTES = /[׳'’‘"״“”`´]/g
const fold = (s: string): string => s.normalize('NFC').replace(QUOTES, '').replace(/[־\-–—]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A matcher for `needle` as a whole word (a letter on either side means it is part of a longer word). Compiled once per needle. */
const wordMatchers = new Map<string, RegExp>()
const wordMatcher = (needle: string): RegExp => {
  let re = wordMatchers.get(needle)
  if (!re) { re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(needle)}(?![\\p{L}\\p{N}])`, 'u'); wordMatchers.set(needle, re) }
  return re
}
const hasWord = (text: string, needle: string) => !!needle && wordMatcher(needle).test(text)

interface CityMatcher { he: string; names: string[]; length: number }
let cityMatchers: CityMatcher[] | null = null
function cities(): CityMatcher[] {
  if (cityMatchers) return cityMatchers
  cityMatchers = Object.keys(ISRAEL_CITY_COORDS).map((he) => {
    const names = new Set([fold(he), fold(cityName(he, 'en')), fold(cityName(he, 'ru'))].filter(Boolean))
    return { he, names: [...names], length: Math.max(...[...names].map((n) => n.length)) }
  })
  // Longest first: "גבעת שמואל" must win over a shorter name inside it, "Kiryat Ono" over "Ono".
  cityMatchers.sort((a, b) => b.length - a.length)
  return cityMatchers
}

/** The known city a text mentions: the longest name found, or null. Hebrew, English and Russian spellings all count. */
export function cityInText(text: string): string | null {
  const folded = fold(text)
  if (!folded) return null
  let best: { he: string; length: number } | null = null
  for (const city of cities()) {
    for (const name of city.names) {
      if (name.length > (best?.length ?? 0) && hasWord(folded, name)) best = { he: city.he, length: name.length }
    }
  }
  return best?.he ?? null
}

const cityPlace = (he: string): BranchPlace => { const c = ISRAEL_CITY_COORDS[he]!; return { lat: c.lat, lng: c.lng, city: he, region: c.region } }
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** Every text the branch carries, in every language. */
function textsOf(b: BranchLike): string[] {
  const out = [b.address, b.name, b.city]
  for (const t of Object.values(b.i18n ?? {})) if (t) out.push(t.address, t.name, t.city)
  return out.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
}

function nearestCity(lat: number, lng: number): { he: string; region: RegionId } | null {
  let best: { he: string; region: RegionId; d: number } | null = null
  for (const [he, c] of Object.entries(ISRAEL_CITY_COORDS)) {
    const d = (c.lat - lat) ** 2 + (c.lng - lng) ** 2
    if (!best || d < best.d) best = { he, region: c.region, d }
  }
  return best
}

const placeCache = new Map<string, BranchPlace | null>()
const PLACE_CACHE_MAX = 4000

/**
 * The branch's city and position, or null when nothing in it names a place we know (it then adds no point, and is never guessed).
 * Resolved once per distinct branch text and remembered: filtering, sorting and the card labels call this for every branch on every pass.
 */
export function resolveBranchPlace(branch: BranchLike): BranchPlace | null {
  const key = `${branch.lat ?? ''}|${branch.lng ?? ''}|${textsOf(branch).join('¦')}|${branch.city ?? ''}`
  if (placeCache.has(key)) return placeCache.get(key) ?? null
  const place = resolveUncached(branch)
  if (placeCache.size >= PLACE_CACHE_MAX) placeCache.clear()
  placeCache.set(key, place)
  return place
}

/** How many branch texts are remembered (for tests). */
export const branchPlaceCacheSize = (): number => placeCache.size

function resolveUncached(branch: BranchLike): BranchPlace | null {
  const texts = textsOf(branch)
  const joined = texts.join(' | ')
  const named = (branch.city && ISRAEL_CITY_COORDS[branch.city.trim()] ? branch.city.trim() : null) ?? cityInText(joined)

  if (finite(branch.lat) && finite(branch.lng)) {
    const near = named ? null : nearestCity(branch.lat, branch.lng)
    const he = named ?? near?.he ?? ''
    return { lat: branch.lat, lng: branch.lng, city: he, region: he ? ISRAEL_CITY_COORDS[he]?.region ?? null : null }
  }

  const folded = fold(joined)
  // A mall belongs to the city it stands in: "Azrieli" in a Haifa address is not the Tel Aviv one.
  const mall = LANDMARKS.find((m) => (!named || !m.city || m.city === named) && m.names.some((n) => hasWord(folded, fold(n))))
  if (mall) return { lat: mall.lat, lng: mall.lng, city: mall.city ?? named ?? nearestCity(mall.lat, mall.lng)?.he ?? '', region: ISRAEL_CITY_COORDS[mall.city ?? named ?? '']?.region ?? nearestCity(mall.lat, mall.lng)?.region ?? null }
  return named ? cityPlace(named) : null
}
