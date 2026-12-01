// Raayonit lists some groups twice: once as a network (ADAM HOTELS, with its hotels as branches) and again as one card per hotel.
// A group is a brand with at least two branches whose names are the names of other brands. Pure (no I/O): the admin API and the tests share it.
import type { RaayonitBrand } from './raayonitCatalog'

export interface ChainGroup { parentKey: string; parentName: string; parentNameEn: string; children: string[] }
export interface ChainLink { parent: string; parentEn: string; role: 'parent' | 'child'; /** The other businesses of the group, by Hebrew name. */ others: string[] }

export const MIN_LINKED_CHILDREN = 2
const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/[\s\-–"'׳״.,]+/g, ' ').trim()

/** The category of a business that operates inside other venues (a hotel spa), so it never parents them. */
const IN_VENUE_CATEGORY = 'Pampering Bundles'

export function chainGroups(brands: readonly (Pick<RaayonitBrand, 'key' | 'nameHe' | 'nameEn' | 'branches'> & { category?: string })[]): ChainGroup[] {
  const byName = new Map<string, (typeof brands)[number]>()
  for (const b of brands) if (!byName.has(norm(b.nameHe))) byName.set(norm(b.nameHe), b)
  const groups: ChainGroup[] = []
  for (const parent of brands) {
    const kids = new Map<string, string>()
    for (const br of parent.branches) {
      const child = byName.get(norm(br.name))
      // A spa operator runs inside other businesses (SORA SPA's branches are titled by the hotels they sit in, "מלון 1935"): it is never their chain.
      const hosted = parent.category === IN_VENUE_CATEGORY && child?.category !== IN_VENUE_CATEGORY
      if (child && !hosted && child.key !== parent.key && norm(child.nameHe) !== norm(parent.nameHe)) kids.set(child.key, child.nameHe)
    }
    if (kids.size >= MIN_LINKED_CHILDREN) groups.push({ parentKey: parent.key, parentName: parent.nameHe, parentNameEn: parent.nameEn, children: [...kids.values()] })
  }
  return groups
}

/** Business name (Hebrew) -> its link. A business in two groups keeps the first. */
export function chainLinkMap(groups: readonly ChainGroup[]): Map<string, ChainLink> {
  const map = new Map<string, ChainLink>()
  for (const g of groups) {
    const members = [g.parentName, ...g.children]
    for (const name of members) {
      const k = norm(name)
      if (!map.has(k)) map.set(k, { parent: g.parentName, parentEn: g.parentNameEn, role: name === g.parentName ? 'parent' : 'child', others: members.filter((m) => m !== name) })
    }
  }
  return map
}

export const linkOf = (map: ReadonlyMap<string, ChainLink>, nameHe: string): ChainLink | null => map.get(norm(nameHe)) ?? null
