// How a Raayonit network page and its own city listings are told apart by name. Pure, client-safe and dependency-light (only the city table), so the
// network page parser, the listing, the print page and the sync share it without an import cycle.
//
//   networkStem      Raayonit's listing names a network's rows "{Network} - {City}" (SORA SPA - תל אביב). The stem is the network part, returned only
//                    when the tail is a city: one we know, or the row's own (the last part of its address). "אצה - סושי בר" has no city tail.
//   withVenueTitles  A network page whose branches all repeat that one name ("SORA SPA - תל אביב" eight times, one per hotel) gives each the venue it
//                    sits in, from the first part of its address ("מלון פיורי 41"). A name that already tells branches apart is kept, and so is the
//                    address (branch keys and admin locks are built from it), so this changes the title only.
import { ruPlaceCities } from './raayonitPlaceNames'

const norm = (s: string): string => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״]/g, '').replace(/[\s\-–]+/g, ' ').trim()
const parts = (address: string): string[] => address.split(',').map((p) => p.trim()).filter(Boolean)
/** A known city, as the city table spells it. */
const isCity = (s: string): boolean => Object.prototype.hasOwnProperty.call(ruPlaceCities, s.replace(/\s+/g, ' ').trim())

/** The network part of a "{Network} - {City}" listing name, or null when the name has no city tail. */
export function networkStem(title: string, address = ''): string | null {
  const m = title.replace(/\s+/g, ' ').trim().match(/^(.+?)\s+[-–]\s+([^-–]+)$/)
  if (!m) return null
  const tail = m[2]!.trim()
  const ownCity = parts(address).pop() ?? ''
  if (!isCity(tail) && norm(tail) !== norm(ownCity)) return null
  return m[1]!.trim() || null
}

/** True when a branch (or listing) name is just the network's own name, alone or as "{Network} - {City}". */
export function isOwnName(name: string, networkName: string, address = ''): boolean {
  const own = norm(networkName)
  if (!own) return false
  if (norm(name) === own) return true
  const stem = networkStem(name, address)
  return stem !== null && norm(stem) === own
}

// The first part of an address names a venue when it starts with one of these words ("מלון סבוי", "ספא רוטשילד 22", "קניון ארנה").
const VENUE_START = /^(?:מלון|ספא|קאנטרי|קניון|מתחם|מרכז|חוצות|פארק|נמל|מגדל|מגדלי|סנטר|hotel|spa)(?:\s|$)/i

/** The venue a branch sits in (the first part of its address), or null when the address starts with a street. */
export function venueOf(address: string): string | null {
  const p = parts(address)
  return p.length >= 2 && VENUE_START.test(p[0]!) ? p[0]! : null
}

/** A network brand's branches with each repeated own-name title replaced by its venue. Idempotent; branches keep every other field. */
export function withVenueTitles<T extends { name: string; address: string }>(networkName: string, branches: readonly T[]): T[] {
  const seen = new Map<string, number>()
  for (const b of branches) seen.set(norm(b.name), (seen.get(norm(b.name)) ?? 0) + 1)
  return branches.map((b) => {
    if ((seen.get(norm(b.name)) ?? 0) < 2 || !isOwnName(b.name, networkName, b.address)) return b
    const venue = venueOf(b.address)
    return venue ? { ...b, name: venue } : b
  })
}

/** An address without its first part when that part only repeats the branch's title ("מלון סבוי, גאולה 5, תל אביב" under "מלון סבוי"). */
export function addressWithoutTitle(address: string, title: string): string {
  const p = parts(address)
  return p.length >= 2 && norm(p[0]!) === norm(title) ? p.slice(1).join(', ') : address
}
