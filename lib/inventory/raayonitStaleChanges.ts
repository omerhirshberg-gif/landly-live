// Closes Raayonit changes that wait for a decision nobody can make any more, before the nightly sync records anything new. Nothing is deleted:
// the row is settled (status dismissed, decidedBy 'sync') with the reason, and the reason keeps it from ever counting as an admin's dismissal.
//   card_missing        a removal whose card is gone from this project
//   already_archived    a removal whose card is already archived (or retired)
//   listed_again        a removal whose business Raayonit lists again tonight
//   already_in_catalog  a new business that has a card now (approved here, or copied from the other environment)
//   redundant_network   a new or returning network page whose every business already has its own card (raayonitRedundantNetwork.ts)
//   network_member      a new business that is only a network's own "{Network} - {City}" listing (SORA SPA - תל אביב of network 263): the
//                       network's row or card is that business (raayonitNetworkMembers.ts)
//   duplicate           an older pending row of the same kind on the same business (recorded before the open lock existed)
// `planStaleSettle` is pure (the sync, the cleanup script and the tests share it); `applyStaleSettle` writes.
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { bareKey, isLockedKind, openLockId } from './raayonitChangeIdentity'
import { brandIdentities } from './raayonitIdentity'
import { isArchivedCard, type ExistingCard } from './raayonitLiveDiff'
import { coveringCards } from './raayonitRedundantNetwork'
import { isNetworkKeyed, networkOfName, type NetworkRef } from './raayonitNetworkMembers'
import { BUSINESS_CHANGES_COLLECTION, BUSINESS_CHANGES_OPEN_COLLECTION } from './ledger/types'

export type StaleReason = 'card_missing' | 'already_archived' | 'listed_again' | 'already_in_catalog' | 'redundant_network' | 'network_member' | 'duplicate'
export const STALE_REASONS: readonly StaleReason[] = ['card_missing', 'already_archived', 'listed_again', 'already_in_catalog', 'redundant_network', 'network_member', 'duplicate']
export const SETTLED_BY = 'sync'

type Data = Record<string, unknown>
export interface ChangeDoc { id: string; data: Data }
export interface StaleSettle { id: string; kind: string; key: string; nameHe: string; reason: StaleReason }

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const millis = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : typeof v === 'number' ? v : 0)
const isActive = (c: ExistingCard) => /^raayonit:[^:]+$/.test(c.sourceKey) && c.sourceKey !== 'raayonit:general' && !isArchivedCard(c)

/**
 * What to settle among the pending rows. `cards` are this project's Raayonit cards as they stand now; `listed` the ids of the cards tonight's
 * live directory matched (pass none outside a sync: nothing is then "listed again").
 */
export function planStaleSettle(rows: readonly ChangeDoc[], cards: readonly ExistingCard[], listed: ReadonlySet<string> = new Set()): StaleSettle[] {
  const pending = rows.filter((r) => r.data.status === 'pending' && r.data.supplierId === 'raayonit' && isLockedKind(str(r.data.kind)))
  const byId = new Map(cards.map((c) => [c.id, c]))
  const active = cards.filter(isActive)
  const activeByKey = new Map(active.map((c) => [bareKey(c.sourceKey), c]))
  const activeByIdentity = new Map<string, ExistingCard>()
  for (const c of active) for (const i of brandIdentities(c.brandName, c.nameEn)) if (!activeByIdentity.has(i)) activeByIdentity.set(i, c)
  // The networks a listing row can belong to: live cards keyed by a NetworkNum, and network pages still waiting for approval.
  const networks: NetworkRef[] = [
    ...active.filter((c) => isNetworkKeyed(c.sourceKey)).map((c) => ({ key: bareKey(c.sourceKey), nameHe: c.brandName, nameEn: c.nameEn })),
    ...pending.filter((r) => str(r.data.kind) === 'added' && isNetworkKeyed(str(r.data.key))).map((r) => ({ key: bareKey(str(r.data.key)), nameHe: str(r.data.nameHe), nameEn: str(r.data.nameEn) })),
  ]
  const out: StaleSettle[] = []
  const settle = (r: ChangeDoc, reason: StaleReason) => out.push({ id: r.id, kind: str(r.data.kind), key: str(r.data.key), nameHe: str(r.data.nameHe), reason })
  const open: ChangeDoc[] = []
  for (const r of pending) {
    const kind = str(r.data.kind)
    const key = bareKey(str(r.data.key))
    const payload = (r.data.payload && typeof r.data.payload === 'object' ? r.data.payload : {}) as Data
    if (kind === 'removed') {
      const card = byId.get(str(payload.offerId)) ?? activeByKey.get(key) ?? cards.find((c) => c.archivedSourceKey === `raayonit:${key}`)
      if (!card) { settle(r, 'card_missing'); continue }
      if (isArchivedCard(card) || card.sourceKey.startsWith('retired:')) { settle(r, 'already_archived'); continue }
      if (listed.has(card.id)) { settle(r, 'listed_again'); continue }
    } else {
      const brand = (payload.brand && typeof payload.brand === 'object' ? payload.brand : {}) as Data
      const names = brandIdentities(str(brand.nameHe) || str(r.data.nameHe), str(brand.nameEn) || str(r.data.nameEn))
      if (activeByKey.has(key) || names.some((i) => activeByIdentity.has(i))) { settle(r, 'already_in_catalog'); continue }
      const branches = Array.isArray(brand.branches) ? (brand.branches as { name?: string; address?: string }[]) : []
      if (!isNetworkKeyed(key) && networkOfName(str(brand.nameHe) || str(r.data.nameHe), branches[0]?.address ?? '', networks)) { settle(r, 'network_member'); continue }
      if (coveringCards(key, branches, cards, undefined, { nameHe: str(brand.nameHe) || str(r.data.nameHe), category: str(brand.category) || undefined })) { settle(r, 'redundant_network'); continue }
    }
    open.push(r)
  }
  // Of what is left, one row per business and kind stays: the newest (its payload is what Raayonit lists now).
  const groups = new Map<string, ChangeDoc[]>()
  for (const r of open) { const g = `${str(r.data.kind)}|${bareKey(str(r.data.key))}`; groups.set(g, [...(groups.get(g) ?? []), r]) }
  for (const g of groups.values()) {
    const newestFirst = [...g].sort((a, b) => millis(b.data.detectedAt) - millis(a.data.detectedAt) || b.id.localeCompare(a.id))
    for (const r of newestFirst.slice(1)) settle(r, 'duplicate')
  }
  return out
}

/** Every pending Raayonit row (an equality query: no index beyond the single-field one). */
export async function readPendingChanges(db: Firestore): Promise<ChangeDoc[]> {
  const snap = await db.collection(BUSINESS_CHANGES_COLLECTION).where('status', '==', 'pending').get()
  return snap.docs.filter((d) => d.data().supplierId === 'raayonit').map((d) => ({ id: d.id, data: d.data() }))
}

/** Writes the plan: each row settled with its reason, and its open lock freed when it held one. Returns the ids settled. */
export async function applyStaleSettle(db: Firestore, plan: readonly StaleSettle[], at: Timestamp = Timestamp.now()): Promise<string[]> {
  for (const s of plan) {
    await db.collection(BUSINESS_CHANGES_COLLECTION).doc(s.id).update({ status: 'dismissed', decidedAt: at, decidedBy: SETTLED_BY, resolvedReason: s.reason })
    const lockRef = db.collection(BUSINESS_CHANGES_OPEN_COLLECTION).doc(openLockId(s.kind, s.key))
    const lock = await lockRef.get()
    if (lock.exists && lock.data()?.changeId === s.id) await lockRef.delete()
  }
  return plan.map((s) => s.id)
}
