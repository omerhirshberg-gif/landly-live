// Applies the SAFE part of a branch drift (a phone, a kosher flag or level, a new branch) to a card's stored branch list, and the removals an admin approved.
// Pure (no I/O): the nightly sync, the approval and the tests share it. Removals are never applied from here by the sync itself.
import { branchI18n } from './raayonitBranchText'
import { branchLabel } from './raayonitCatalog'
import { branchKey, type BranchDriftEntry } from './raayonitBranchDrift'
import { MAX_OFFER_BRANCHES } from '@/lib/offers/branches'
import { resolveBranchPlace } from '@/lib/branchPlace'
import { kosherCounts, kosherFields, kosherLevelOf, kosherSuffix, levelOfState } from '@/lib/offers/kosher'

type StoredBranch = Record<string, unknown>

const coords = (b: { name: string; city?: string; address: string }): { lat?: number; lng?: number } => {
  const at = resolveBranchPlace(b)
  return at ? { lat: at.lat, lng: at.lng } : {}
}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const keyOf = (b: StoredBranch) => branchKey({ address: str(b.address), name: str(b.name) })

/** The counters a card derives from its branches; recomputed whenever the list changes. */
export function branchCounters(branches: readonly StoredBranch[]): { chainsCount: number; participatingChains: string[]; kosherBranchCount: number; mehadrinBranchCount: number } {
  const chains = branches.map((b) => `${branchLabel({ name: str(b.name), address: str(b.address), phone: str(b.phone), city: str(b.city) })}${kosherSuffix(kosherLevelOf(b))}`)
  const unique = [...new Set(chains)]
  return { chainsCount: unique.length, participatingChains: unique, ...kosherCounts(branches) }
}

/** The card's branches with the entry's phone and kosher changes and its new branches applied. */
export function applySafeDrift(current: readonly StoredBranch[], entry: BranchDriftEntry, brandHe: string): StoredBranch[] {
  const next = current.map((b) => ({ ...b }))
  for (const c of entry.changed) {
    const hit = next.find((b) => keyOf(b) === branchKey({ address: c.address }))
    if (!hit) continue
    if (c.field === 'phone') { hit.phone = c.after; continue }
    // 'false', 'true' (kosher) or 'mehadrin'; a branch that is no longer kosher loses its level too.
    const { kosher, kosherLevel } = kosherFields(levelOfState(c.after))
    hit.kosher = kosher
    if (kosherLevel) hit.kosherLevel = kosherLevel
    else delete hit.kosherLevel
  }
  const have = new Set(next.map(keyOf))
  for (const a of entry.added) {
    if (next.length >= MAX_OFFER_BRANCHES) break
    const k = branchKey({ address: a.address })
    if (have.has(k)) continue
    have.add(k)
    const base = { name: a.name ?? '', city: a.city ?? '', address: a.address }
    next.push({ ...base, ...coords(base), phone: a.phone, ...kosherFields(kosherLevelOf(a)), i18n: branchI18n(base, brandHe) })
  }
  return next
}

/** The card's branches without the ones at these addresses (an approved removal). */
export function removeBranches(current: readonly StoredBranch[], addresses: readonly string[]): StoredBranch[] {
  const gone = new Set(addresses.map((a) => branchKey({ address: a })))
  return current.filter((b) => !gone.has(keyOf(b)))
}

/** What approving a branch removal does to a card: every branch as a label, split into the ones that leave and the ones that stay. */
export interface BranchDiff { current: number; removed: string[]; remaining: string[] }

export function branchDiffOf(current: readonly StoredBranch[], addresses: readonly string[]): BranchDiff {
  const gone = new Set(addresses.map((a) => branchKey({ address: a })))
  const label = (b: StoredBranch) => branchLabel({ name: str(b.name), address: str(b.address), phone: str(b.phone), city: str(b.city) }) || str(b.address)
  const removed = current.filter((b) => gone.has(keyOf(b))).map(label)
  // A listed address the card no longer has still shows as leaving, so the list never hides what Raayonit reported.
  const matched = new Set(current.filter((b) => gone.has(keyOf(b))).map(keyOf))
  for (const a of addresses) if (!matched.has(branchKey({ address: a })) && a.trim()) removed.push(a.trim())
  return { current: current.length, removed, remaining: current.filter((b) => !gone.has(keyOf(b))).map(label) }
}
