// Reconciles the Raayonit cards we hold with Raayonit's PRINT page (raayonitPrintList.ts), the directory's source of truth:
//   - every active card gets the Raayonit section(s) the print page files it under (`raayonitCategory`, `raayonitCategories`) and the
//     GoLandly category of the one category table (`category`), so Holmes Place is a spa and Perks -> Fashion lists fashion;
//   - a card whose business the print page no longer lists is hidden (archived, never deleted: vouchers already sold keep working).
// `planPrintReconcile` is pure (the tests, the CLI dry run and the nightly sync share it); `applyPrintReconcile` writes.
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { knownCategory } from './raayonitCatalog'
import { classifyPrint, primaryCategory, printIdentitySet, type PrintList, type PrintRow } from './raayonitPrintList'
import { brandIdentities } from './raayonitIdentity'
import type { RaayonitCategoryId } from '@/lib/offers/raayonitCategories'

export const PRINT_ARCHIVED_REASON = 'removed_from_raayonit_catalog'
/** At most this many cards (or this fraction of the active ones) are hidden in one run; more means the page, not the directory, changed. */
export const MAX_PRINT_HIDDEN = 15
export const PRINT_HIDDEN_FRACTION = 0.1
/** If fewer than this share of our active cards is found on the print page, the page (or our matching) is wrong: nothing is changed. */
export const MIN_MATCH_SHARE = 0.8

export interface ReconCard {
  id: string
  sourceKey: string
  brandName: string
  nameEn?: string
  category?: string
  raayonitCategory?: string
  raayonitCategories?: string[]
  /** A card an admin restored by hand is never hidden by the sync. */
  restored?: boolean
  /** The names of the card's branches: a network card (numeric key) is still listed while the print page names any of its businesses. */
  branchNames?: string[]
}

export interface CardUpdate {
  id: string
  nameHe: string
  category?: { from?: string; to: string }
  raayonitCategory?: { from?: string; to: RaayonitCategoryId }
  raayonitCategories?: { from?: string[]; to: RaayonitCategoryId[] }
}
export interface ReconcilePlan {
  updates: CardUpdate[]
  hide: { id: string; sourceKey: string; nameHe: string }[]
  /** Print rows no card matches: businesses Raayonit lists that we do not hold (the daily diff records them as additions). */
  unlisted: PrintRow[]
  active: number
  matched: number
  unchanged: number
  /** Set when the plan must not be applied (an implausible share of hidden or unmatched cards). */
  blocked?: string
}

const sameList = (a?: readonly string[], b?: readonly string[]) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i])

export const isActiveRaayonitCard = (c: Pick<ReconCard, 'sourceKey'>): boolean => /^raayonit:[^:]+$/.test(c.sourceKey) && c.sourceKey !== 'raayonit:general'

export function planPrintReconcile(cards: readonly ReconCard[], list: PrintList): ReconcilePlan {
  const active = cards.filter(isActiveRaayonitCard)
  const { byKey, unmatched } = classifyPrint(list, active.map((c) => ({ key: c.id, nameHe: c.brandName, nameEn: c.nameEn, network: /^raayonit:\d+$/.test(c.sourceKey) })))
  const plan: ReconcilePlan = { updates: [], hide: [], unlisted: unmatched, active: active.length, matched: 0, unchanged: 0 }
  // Raayonit prints a network's businesses under their own names (ADAM HOTELS as its four hotels), never the network's: that is still listed.
  const printed = printIdentitySet(list)
  const listedByBranches = (c: ReconCard) => /^raayonit:\d+$/.test(c.sourceKey) && (c.branchNames ?? []).some((n) => brandIdentities(n).some((i) => printed.has(i)))
  for (const card of active) {
    const sections = byKey.get(card.id)
    if (!sections && listedByBranches(card)) { plan.matched++; plan.unchanged++; continue }
    if (!sections) {
      if (!card.restored) plan.hide.push({ id: card.id, sourceKey: card.sourceKey, nameHe: card.brandName })
      continue
    }
    plan.matched++
    const primary = primaryCategory(sections)!
    const all = [primary, ...sections.filter((s) => s !== primary)]
    const update: CardUpdate = { id: card.id, nameHe: card.brandName }
    const landly = knownCategory(card.brandName, card.nameEn ?? '')
    if (landly && landly !== card.category) update.category = { from: card.category, to: landly }
    if (primary !== card.raayonitCategory) update.raayonitCategory = { from: card.raayonitCategory, to: primary }
    if (!sameList(card.raayonitCategories, all)) update.raayonitCategories = { from: card.raayonitCategories, to: all }
    if (update.category || update.raayonitCategory || update.raayonitCategories) plan.updates.push(update)
    else plan.unchanged++
  }
  const cap = Math.min(MAX_PRINT_HIDDEN, Math.max(1, Math.ceil(active.length * PRINT_HIDDEN_FRACTION)))
  if (active.length > 0 && plan.matched / active.length < MIN_MATCH_SHARE) plan.blocked = `only ${plan.matched} of ${active.length} cards were found on the print page (minimum ${Math.round(MIN_MATCH_SHARE * 100)}%)`
  else if (plan.hide.length > cap) plan.blocked = `${plan.hide.length} cards would be hidden (limit ${cap})`
  return plan
}

const CHUNK = 200

/** Writes a plan. Never called with a blocked plan unless the caller forces it. */
export async function applyPrintReconcile(db: Firestore, plan: ReconcilePlan): Promise<{ updated: number; hidden: number }> {
  const now = Timestamp.now()
  for (let i = 0; i < plan.updates.length; i += CHUNK) {
    const batch = db.batch()
    for (const u of plan.updates.slice(i, i + CHUNK)) {
      batch.update(db.collection('offers').doc(u.id), {
        ...(u.category ? { category: u.category.to } : {}),
        ...(u.raayonitCategory ? { raayonitCategory: u.raayonitCategory.to } : {}),
        ...(u.raayonitCategories ? { raayonitCategories: u.raayonitCategories.to } : {}),
      })
    }
    await batch.commit()
  }
  for (let i = 0; i < plan.hide.length; i += CHUNK) {
    const batch = db.batch()
    for (const c of plan.hide.slice(i, i + CHUNK)) {
      batch.update(db.collection('offers').doc(c.id), {
        published: false, raayonitSyncPending: false, archivedReason: PRINT_ARCHIVED_REASON, archivedAt: now, archivedSourceKey: c.sourceKey,
        sourceKey: `retired:${c.id}`, retiredAt: now, retiredReason: 'not on the Raayonit print page',
      })
    }
    await batch.commit()
  }
  return { updated: plan.updates.length, hidden: plan.hide.length }
}

/** The card fields the plan reads, from a Firestore offer document. */
export function reconCardOf(id: string, d: FirebaseFirestore.DocumentData): ReconCard {
  return {
    id,
    sourceKey: typeof d.sourceKey === 'string' ? d.sourceKey : '',
    brandName: String(d.brandName ?? ''),
    nameEn: typeof d.businessTranslations?.en?.businessName === 'string' ? d.businessTranslations.en.businessName : undefined,
    category: typeof d.category === 'string' ? d.category : undefined,
    raayonitCategory: typeof d.raayonitCategory === 'string' ? d.raayonitCategory : undefined,
    raayonitCategories: Array.isArray(d.raayonitCategories) ? d.raayonitCategories.filter((x: unknown): x is string => typeof x === 'string') : undefined,
    restored: !!d.restoredAt,
    branchNames: Array.isArray(d.branches) ? d.branches.map((b: { name?: unknown }) => (typeof b?.name === 'string' ? b.name : '')).filter(Boolean) : [],
  }
}

/** Reads every Raayonit brand card (the multi-chain card and archived cards are not brand cards). */
export async function readReconCards(db: Firestore): Promise<ReconCard[]> {
  const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
  return snap.docs.filter((d) => d.data().perkScope !== 'multi_chain').map((d) => reconCardOf(d.id, d.data()))
}
