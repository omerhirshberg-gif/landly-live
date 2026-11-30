import 'server-only'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { PaymentError } from '@/lib/payments/paymentValidation'
import { syncRaayonitCatalog, type SnapshotBrand, type TranslateBatch } from '../raayonitCatalogSync'
import { BUSINESS_CHANGES_COLLECTION } from './types'
import { branchKey } from '../raayonitBranchDrift'
import { branchLockId, type BranchLock } from '../raayonitChangeHash'
import { branchCounters, removeBranches } from '../raayonitSafeApply'

export const ARCHIVED_REASON = 'removed_from_raayonit_catalog'

export interface ApprovalDeps {
  origin?: string
  translateBatch?: TranslateBatch
  /** Tests and the admin route may swap the catalogue writer. */
  apply?: typeof syncRaayonitCatalog
}

/**
 * Applies ONE recorded change to the storefront. Refuses while Raayonit display is off (the caller passes the flag, resolved
 * by isRaayonitDisplayEnabled()), so nothing Raayonit-branded can go live before their written approval.
 */
/** Kinds that only record what the sync already did or noticed: reviewing them touches no card, so they need no display flag. */
export const ACKNOWLEDGE_KINDS: readonly string[] = ['updated', 'method_changed']

type Applied = 'published' | 'staged' | 'archived' | 'acknowledged' | 'branches_removed'

/** Remembers a decided branch change on its card: the hash (never re-flagged) and, for branches, which way the admin settled each one. */
async function rememberDecision(db: Firestore, change: FirebaseFirestore.DocumentData, lock: BranchLock | null) {
  const offerId = typeof change.payload?.offerId === 'string' ? (change.payload.offerId as string) : ''
  if (!offerId) return
  const addresses = Array.isArray(change.payload?.addresses) ? (change.payload.addresses as string[]) : []
  const locks = lock ? Object.fromEntries(addresses.map((a) => [branchLockId(branchKey({ address: a })), lock])) : {}
  const ref = db.collection('offers').doc(offerId)
  if (!(await ref.get()).exists) return
  await ref.set({ ...(typeof change.contentHash === 'string' ? { reviewedHashes: FieldValue.arrayUnion(change.contentHash) } : {}), ...(lock ? { branchLocks: locks } : {}) }, { merge: true })
}

export async function approveBusinessChange(db: Firestore, changeId: string, actor: string, displayEnabled: boolean, deps: ApprovalDeps = {}): Promise<{ applied: Applied }> {
  const peek = await db.collection(BUSINESS_CHANGES_COLLECTION).doc(changeId).get()
  const needsFlag = !peek.exists || !ACKNOWLEDGE_KINDS.includes(String(peek.data()!.kind))
  if (needsFlag && !displayEnabled) throw new PaymentError('Raayonit display is switched off, so changes cannot go live. Enable the flag first.', 409)
  const ref = db.collection(BUSINESS_CHANGES_COLLECTION).doc(changeId)
  const snap = await ref.get()
  if (!snap.exists) throw new PaymentError('Change not found.', 404)
  const change = snap.data()!
  if (change.status !== 'pending') throw new PaymentError('This change was already decided.', 409)
  const now = Timestamp.now()
  let applied: Applied = 'acknowledged'
  if (change.kind === 'added' && change.payload?.brand) {
    const brand = change.payload.brand as SnapshotBrand
    const reuse = typeof change.payload.reuseOfferId === 'string' ? new Map([[brand.key, change.payload.reuseOfferId as string]]) : undefined
    const known = change.payload.known === true
    const later: (() => Promise<void>)[] = []
    await (deps.apply ?? syncRaayonitCatalog)(db, {
      brands: [brand], origin: deps.origin ?? 'https://golandly.com', translateBatch: deps.translateBatch, after: (t) => { later.push(t) },
      partial: { decide: () => (known ? { published: true, pending: false } : { published: false, pending: true }), reuse },
    })
    for (const t of later) await t()
    applied = known ? 'published' : 'staged'
  } else if (change.kind === 'removed' && typeof change.payload?.offerId === 'string') {
    const offerId = change.payload.offerId as string
    await db.collection('offers').doc(offerId).update({
      published: false, raayonitSyncPending: false, pendingSince: FieldValue.delete(), archivedReason: ARCHIVED_REASON, archivedAt: now, archivedSourceKey: change.payload.sourceKey ?? '',
      sourceKey: `retired:${offerId}`, retiredAt: now, retiredReason: 'not in the Raayonit catalogue',
    })
    applied = 'archived'
  } else if (change.kind === 'branches_removed' && typeof change.payload?.offerId === 'string') {
    // The admin agrees Raayonit dropped these branches: they leave the card and stay out even if Raayonit lists them again.
    const offerRef = db.collection('offers').doc(change.payload.offerId as string)
    const offer = await offerRef.get()
    if (offer.exists) {
      const branches = removeBranches(Array.isArray(offer.data()!.branches) ? (offer.data()!.branches as Record<string, unknown>[]) : [], (change.payload.addresses as string[] | undefined) ?? [])
      await offerRef.update({ branches, ...branchCounters(branches) })
    }
    await rememberDecision(db, change, 'removed')
    applied = 'branches_removed'
  }
  if (applied === 'acknowledged') await rememberDecision(db, change, null)
  await ref.update({ status: 'approved', decidedAt: now, decidedBy: actor })
  return { applied }
}

export async function dismissBusinessChange(db: Firestore, changeId: string, actor: string): Promise<void> {
  const ref = db.collection(BUSINESS_CHANGES_COLLECTION).doc(changeId)
  const snap = await ref.get()
  if (!snap.exists) throw new PaymentError('Change not found.', 404)
  if (snap.data()!.status !== 'pending') throw new PaymentError('This change was already decided.', 409)
  // Keeping the branches is a decision too: Raayonit not listing them is not reported again.
  await rememberDecision(db, snap.data()!, snap.data()!.kind === 'branches_removed' ? 'keep' : null)
  await ref.update({ status: 'dismissed', decidedAt: Timestamp.now(), decidedBy: actor })
}

/**
 * Marks pending "already applied" changes (updated, method_changed) as reviewed, many at once. Anything that needs a decision
 * (a new business, a closure, a branch removal) is left alone, whatever ids were sent. Returns the ids actually changed, for the undo.
 */
export async function reviewBusinessChanges(db: Firestore, ids: readonly string[], actor: string): Promise<string[]> {
  const done: string[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const snaps = await db.getAll(...ids.slice(i, i + 200).map((id) => db.collection(BUSINESS_CHANGES_COLLECTION).doc(id)))
    const batch = db.batch()
    const now = Timestamp.now()
    for (const snap of snaps) {
      const d = snap.data()
      if (!snap.exists || !d || d.status !== 'pending' || !ACKNOWLEDGE_KINDS.includes(String(d.kind))) continue
      batch.update(snap.ref, { status: 'approved', decidedAt: now, decidedBy: actor })
      if (typeof d.payload?.offerId === 'string' && typeof d.contentHash === 'string') batch.set(db.collection('offers').doc(d.payload.offerId as string), { reviewedHashes: FieldValue.arrayUnion(d.contentHash) }, { merge: true })
      done.push(snap.id)
    }
    await batch.commit()
  }
  return done
}

/** Puts changes reviewed in bulk back to pending (the undo toast). Only those this actor reviewed. */
export async function undoReviewedChanges(db: Firestore, ids: readonly string[], actor: string): Promise<number> {
  let n = 0
  for (let i = 0; i < ids.length; i += 200) {
    const snaps = await db.getAll(...ids.slice(i, i + 200).map((id) => db.collection(BUSINESS_CHANGES_COLLECTION).doc(id)))
    const batch = db.batch()
    for (const snap of snaps) {
      const d = snap.data()
      if (!snap.exists || !d || d.status !== 'approved' || d.decidedBy !== actor || !ACKNOWLEDGE_KINDS.includes(String(d.kind))) continue
      batch.update(snap.ref, { status: 'pending', decidedAt: null, decidedBy: null })
      if (typeof d.payload?.offerId === 'string' && typeof d.contentHash === 'string') batch.set(db.collection('offers').doc(d.payload.offerId as string), { reviewedHashes: FieldValue.arrayRemove(d.contentHash) }, { merge: true })
      n++
    }
    await batch.commit()
  }
  return n
}
