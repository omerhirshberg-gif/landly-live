// What a stored Raayonit card needs so its branches' kosher flags and levels ("כשר" / "כשר למהדרין") match the catalogue (the bundled snapshot,
// after the listing's kosher levels were carried onto the network brands). Pure: scripts/fix-raayonit-kosher.mts reads the cards and writes these
// fields, nothing else. It only ever turns a flag ON or raises its level (a branch the catalogue does not flag keeps what the card had), never
// touches a name, address, phone or translation, and calls no translator.
import { branchLabel, type RaayonitBrand } from './raayonitCatalog'
import { kosherLevelOf, kosherSuffix, splitKosherSuffix, stricterLevel, type KosherLevel } from '../offers/kosher'

export { KOSHER_SUFFIX, MEHADRIN_SUFFIX } from '../offers/kosher'

export interface KosherCardBranch { name?: string; address?: string; phone?: string; kosher?: boolean; kosherLevel?: KosherLevel; [extra: string]: unknown }
export interface KosherCard { branches?: KosherCardBranch[]; participatingChains?: unknown; kosherBranchCount?: unknown; mehadrinBranchCount?: unknown }
export interface KosherFix { branches: KosherCardBranch[]; kosherBranchCount: number; mehadrinBranchCount: number; participatingChains: string[]; flagged: number }

const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״,]/g, '').replace(/[\s\-–]+/g, ' ').trim()
const placeKey = (b: { address?: string; name?: string }) => norm(b.address || '') || norm(b.name || '')

/** Each key's stricter level over every branch that lands on it. */
function levelsBy<B extends { kosher?: unknown; kosherLevel?: unknown }>(branches: readonly B[], keyOf: (b: B) => string): Map<string, KosherLevel> {
  const out = new Map<string, KosherLevel>()
  for (const b of branches) {
    const level = kosherLevelOf(b)
    if (level) out.set(keyOf(b), stricterLevel(out.get(keyOf(b)), level)!)
  }
  return out
}

/** The fields to write for one card, or null when it already matches. `flagged` counts the branches whose flag or level changes. */
export function planKosherFix(card: KosherCard, brand: Pick<RaayonitBrand, 'branches'>): KosherFix | null {
  if (!Array.isArray(card.branches) || card.branches.length === 0) return null
  const catalogue = levelsBy(brand.branches, placeKey)
  let flagged = 0
  const branches = card.branches.map((b) => {
    const level = stricterLevel(kosherLevelOf(b), catalogue.get(placeKey(b)))
    // Not kosher anywhere, or already stored with its level spelled out.
    if (!level || (b.kosher === true && b.kosherLevel === level)) return b
    flagged++
    return { ...b, kosher: true, kosherLevel: level }
  })
  const count = (list: readonly { kosher?: unknown; kosherLevel?: unknown }[], only?: KosherLevel) => list.filter((b) => (only ? kosherLevelOf(b) === only : kosherLevelOf(b) !== null)).length
  // The catalogue can list more branches than the card stores (MAX_OFFER_BRANCHES), so a count takes the larger of the two.
  const kosherBranchCount = Math.max(count(brand.branches), count(branches))
  const mehadrinBranchCount = Math.min(kosherBranchCount, Math.max(count(brand.branches, 'mehadrin'), count(branches, 'mehadrin')))
  // Each entry names its branch's level: " · כשר" or " · כשר למהדרין", by the branch label on the catalogue or the card.
  const byLabel = levelsBy([...brand.branches, ...branches], (b) => branchLabel({ name: String(b.name ?? ''), address: String(b.address ?? ''), phone: String(b.phone ?? ''), ...(typeof b.city === 'string' ? { city: b.city } : {}) }))
  const chains = Array.isArray(card.participatingChains) ? card.participatingChains.filter((x): x is string => typeof x === 'string') : []
  const participatingChains = chains.map((entry) => {
    const { base, level: had } = splitKosherSuffix(entry)
    const level = stricterLevel(had, byLabel.get(base))
    return level ? `${base}${kosherSuffix(level)}` : entry
  })
  const chainsChanged = participatingChains.some((entry, i) => entry !== chains[i])
  const storedMehadrin = typeof card.mehadrinBranchCount === 'number' ? card.mehadrinBranchCount : 0
  if (flagged === 0 && !chainsChanged && card.kosherBranchCount === kosherBranchCount && storedMehadrin === mehadrinBranchCount) return null
  return { branches, kosherBranchCount, mehadrinBranchCount, participatingChains, flagged }
}
