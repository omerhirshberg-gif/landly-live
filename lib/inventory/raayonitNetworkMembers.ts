// A Raayonit network page and its own rows in the live listing are ONE business. Raayonit lists a network (SORA SPA, NetworkNum=263) on its own page,
// and the same branches again in the listing as "{Network} - {City}" rows (SORA SPA - תל אביב). Matched by name alone they were two new businesses:
// the network (its logo, every branch) and a listing card with one branch and no logo. The rule here makes the listing rows MEMBERS of the network:
//   - a listing entry whose name is "{Network} - {City}" of a network named this run, or of a live card keyed by a NetworkNum, is never a business
//     of its own (the diff folds it, or counts it as that card's);
//   - the network brand takes its members' rows: kosher flags, each branch's own description and city, notes and website, matched by address.
// Only a network page anchors the rule: two businesses that merely share a stem and a city suffix (אורכידאה אילת, אורכידאה תל אביב) stay apart.
// Pure (no I/O): the daily sync, the drift check, the stale-change cleanup and the tests share it.
import { dedupeTerms } from '../offers/dedupeTerms'
import { withStricterKosher } from '../offers/kosher'
import { inferMethods, type RaayonitBranch, type RaayonitBrand } from './raayonitCatalog'
import { brandIdentities } from './raayonitIdentity'
import { brandOfRow, type ListingRow } from './raayonitListing'
import { networkStem, withVenueTitles } from './raayonitNetworkNames'

export interface NetworkRef { key: string; nameHe: string; nameEn?: string }

/** A NetworkNum key (`263`, or `raayonit:263` as a card stores it). */
export const isNetworkKeyed = (key: string): boolean => /^\d+$/.test(key.replace(/^raayonit:/, ''))

/** The key of the network a listing name is a city listing of, or null. */
export function networkOfName(title: string, address: string, networks: readonly NetworkRef[]): string | null {
  const stem = networkStem(title, address)
  if (!stem) return null
  const ids = new Set(brandIdentities(stem))
  return networks.find((n) => brandIdentities(n.nameHe, n.nameEn ?? '').some((i) => ids.has(i)))?.key ?? null
}

/** The networks known right now: network entries with a name (this run) and live cards keyed by a NetworkNum. */
export function networkRefs(
  entries: readonly { key: string; nameHe: string; nameEn: string; source: string }[],
  cards: readonly { sourceKey: string; brandName: string; nameEn?: string; published?: boolean }[] = [],
): NetworkRef[] {
  const out = new Map<string, NetworkRef>()
  for (const e of entries) if (e.source === 'network' && e.nameHe) out.set(e.key, { key: e.key, nameHe: e.nameHe, nameEn: e.nameEn })
  for (const c of cards) {
    const key = c.sourceKey.replace(/^raayonit:/, '')
    if (/^raayonit:\d+$/.test(c.sourceKey) && !out.has(key)) out.set(key, { key, nameHe: c.brandName, nameEn: c.nameEn })
  }
  return [...out.values()]
}

/** Per listing entry key, the network key it belongs to. `rows` give each entry its address, so a city we do not list still counts. */
export function networkMembership(
  entries: readonly { key: string; nameHe: string; source: string }[],
  networks: readonly NetworkRef[],
  rows: readonly Pick<ListingRow, 'title' | 'sectionId' | 'sid' | 'address'>[] = [],
): Map<string, string> {
  const out = new Map<string, string>()
  if (networks.length === 0) return out
  const addressOf = new Map<string, string>()
  for (const r of rows) { const k = brandOfRow(r).key; if (!addressOf.has(k)) addressOf.set(k, r.address) }
  for (const e of entries) {
    if (e.source !== 'listing' || !e.nameHe || isNetworkKeyed(e.key)) continue
    const net = networkOfName(e.nameHe, addressOf.get(e.key) ?? '', networks)
    if (net) out.set(e.key, net)
  }
  return out
}

const addrNorm = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״,]/g, '').replace(/[\s\-–]+/g, ' ').trim()
const placeOf = (b: Pick<RaayonitBranch, 'address' | 'name'>) => addrNorm(b.address || '') || addrNorm(b.name || '')

/**
 * The network brand with its members' rows merged in. The network leads (its name, key, logo, branch order); a member branch at the same address
 * gives it its kosher flag (the stricter level of the two), city, phone, booking channel and description; a member branch the network page does not list is added. Repeated
 * own-name titles become the venue each branch sits in (raayonitNetworkNames.ts). Idempotent.
 */
export function mergeNetworkMembers<T extends RaayonitBrand>(network: T, members: readonly RaayonitBrand[]): T {
  const listed = new Map<string, RaayonitBranch>()
  for (const m of members) for (const b of m.branches) if (!listed.has(placeOf(b))) listed.set(placeOf(b), b)
  const used = new Set<string>()
  const branches: RaayonitBranch[] = network.branches.map((b) => {
    const own = listed.get(placeOf(b))
    if (!own) return b
    used.add(placeOf(b))
    return {
      // The stricter kosher level of the two copies ("כשר למהדרין" over "כשר").
      ...withStricterKosher(b, own),
      phone: b.phone || own.phone,
      ...(b.city || own.city ? { city: b.city || own.city } : {}),
      ...(b.bookingChannel || own.bookingChannel ? { bookingChannel: b.bookingChannel ?? own.bookingChannel } : {}),
      ...(b.note !== undefined || own.note !== undefined ? { note: b.note || own.note || '' } : {}),
    }
  })
  for (const [place, b] of listed) if (!used.has(place)) branches.push(b)
  const restrictions = dedupeTerms([...network.restrictions, ...members.flatMap((m) => m.restrictions)])
  return {
    ...network,
    // Raayonit's own listing section is the more specific category (the network page only infers one from its name and terms).
    category: members.find((m) => m.category)?.category ?? network.category,
    logoUrl: network.logoUrl || members.find((m) => m.logoUrl)?.logoUrl || '',
    siteUrl: network.siteUrl || members.find((m) => m.siteUrl)?.siteUrl || '',
    restrictions,
    methods: [...new Set([...network.methods, ...members.flatMap((m) => m.methods), ...inferMethods(restrictions)])],
    branches: withVenueTitles(network.nameHe, branches),
  }
}
