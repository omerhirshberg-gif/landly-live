import 'server-only'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { PaymentError } from '@/lib/payments/paymentValidation'
import { syncRaayonitCatalog, type SnapshotBrand, type TranslateBatch } from '../raayonitCatalogSync'
import { BUSINESS_CHANGES_COLLECTION } from './types'
import { closeDuplicatePending, releaseOpenLock } from './businessChanges'
import { branchKey } from '../raayonitBranchDrift'
import { branchLockId, type BranchLock } from '../raayonitChangeHash'
import { branchCounters, removeBranches } from '../raayonitSafeApply'
import { resolveChangeCard, type ResolvedCard } from '../raayonitCardLookup'

export const ARCHIVED_REASON = 'removed_from_raayonit_catalog'

/** A linked change ("also apply to linked businesses") that could not be decided: its id, an HTTP-like status and a safe message. */
export interface LinkedFailure { id: string; status: number; error: string }
export const linkedFailure = (id: string, error: unknown): LinkedFailure =>
  error instanceof PaymentError ? { id, status: error.status, error: error.message } : { id, status: 500, error: 'Could not apply the change.' }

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

/** `card_missing`: the card is gone from this project (deleted, or never mirrored here), so the row is settled without touching any card. */
type Applied = 'published' | 'staged' | 'archived' | 'acknowledged' | 'branches_removed' | 'card_missing'

type Change = FirebaseFirestore.DocumentData

/**
 * The change's card in this project (raayonitCardLookup.ts). When it was found by key or name, the row's offerId is pointed at it, so later
 * reads (the mirror, the undo) use this project's id; a row recorded on the other environment otherwise keeps that environment's id.
 */
async function cardOf(db: Firestore, ref: FirebaseFirestore.DocumentReference, change: Change): Promise<ResolvedCard | null> {
  const found = await resolveChangeCard(db, change)
  if (!found) return null
  const payload = (change.payload ?? {}) as Record<string, unknown>
  if (found.by !== 'id' && typeof payload.offerId === 'string' && payload.offerId !== found.id) {
    change.payload = { ...payload, offerId: found.id }
    await ref.update({ payload: change.payload })
  }
  return found
}

/** Remembers a decided branch change on its card: the hash (never re-flagged) and, for branches, which way the admin settled each one. */
async function rememberDecision(card: ResolvedCard | null, change: Change, lock: BranchLock | null) {
  if (!card) return
  const addresses = Array.isArray(change.payload?.addresses) ? (change.payload.addresses as string[]) : []
  const locks = lock ? Object.fromEntries(addresses.map((a) => [branchLockId(branchKey({ address: a })), lock])) : {}
  await card.ref.set({ ...(typeof change.contentHash === 'string' ? { reviewedHashes: FieldValue.arrayUnion(change.contentHash) } : {}), ...(lock ? { branchLocks: locks } : {}) }, { merge: true })
}

export async function approveBusinessChange(db: Firestore, changeId: string, actor: string, displayEnabled: boolean, deps: ApprovalDeps = {}): Promise<{ applied: Applied; duplicates?: string[] }> {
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
    // A reused card id from the other environment is replaced by this project's card for the brand, or dropped (the sync then matches by key).
    const reuseCard = typeof change.payload.reuseOfferId === 'string' ? await resolveChangeCard(db, { key: change.key, payload: { reuseOfferId: change.payload.reuseOfferId } }) : null
    const reuse = reuseCard ? new Map([[brand.key, reuseCard.id]]) : undefined
    // The row then names this project's card, so the mirror, the undo and later reads never chase the other environment's id.
    if (reuseCard && reuseCard.id !== change.payload.reuseOfferId) {
      change.payload = { ...change.payload, reuseOfferId: reuseCard.id }
      await ref.update({ payload: change.payload })
    }
    // One step: approving a new business publishes it (a business with no bundled image shows the Raayonit mark; its category can be edited later).
    const later: (() => Promise<void>)[] = []
    await (deps.apply ?? syncRaayonitCatalog)(db, {
      brands: [brand], origin: deps.origin ?? 'https://golandly.com', translateBatch: deps.translateBatch, after: (t) => { later.push(t) },
      partial: { decide: () => ({ published: true, pending: false }), reuse },
    })
    for (const t of later) await t()
    applied = 'published'
  } else if (change.kind === 'removed') {
    const card = await cardOf(db, ref, change)
    if (!card) applied = 'card_missing'
    else if (typeof card.card.data()!.sourceKey === 'string' && (card.card.data()!.sourceKey as string).startsWith('retired:')) applied = 'archived' // already archived here
    else {
      await card.ref.update({
        published: false, raayonitSyncPending: false, pendingSince: FieldValue.delete(), archivedReason: ARCHIVED_REASON, archivedAt: now,
        archivedSourceKey: change.payload?.sourceKey ?? card.card.data()!.sourceKey ?? '', sourceKey: `retired:${card.id}`, retiredAt: now, retiredReason: 'not in the Raayonit catalogue',
      })
      applied = 'archived'
    }
  } else if (change.kind === 'branches_removed') {
    // The admin agrees Raayonit dropped these branches: they leave the card and stay out even if Raayonit lists them again.
    const card = await cardOf(db, ref, change)
    if (!card) applied = 'card_missing'
    else {
      const data = card.card.data()!
      const branches = removeBranches(Array.isArray(data.branches) ? (data.branches as Record<string, unknown>[]) : [], (change.payload?.addresses as string[] | undefined) ?? [])
      await card.ref.update({ branches, ...branchCounters(branches) })
      await rememberDecision(card, change, 'removed')
      applied = 'branches_removed'
    }
  }
  if (applied === 'acknowledged') await rememberDecision(await cardOf(db, ref, change), change, null)
  await ref.update({ status: 'approved', decidedAt: now, decidedBy: actor, ...(applied === 'card_missing' ? { resolvedReason: 'card_missing' } : {}) })
  // The same business recorded on earlier nights leaves the list with it, and the business is free to be recorded again later.
  const duplicates = await closeDuplicatePending(db, changeId, change, 'approved', actor, now)
  await releaseOpenLock(db, changeId, change, duplicates)
  return { applied, ...(duplicates.length ? { duplicates } : {}) }
}

/** Dismisses a change; returns the ids of the same business's older pending duplicates it closed too. */
export async function dismissBusinessChange(db: Firestore, changeId: string, actor: string): Promise<string[]> {
  const ref = db.collection(BUSINESS_CHANGES_COLLECTION).doc(changeId)
  const snap = await ref.get()
  if (!snap.exists) throw new PaymentError('Change not found.', 404)
  if (snap.data()!.status !== 'pending') throw new PaymentError('This change was already decided.', 409)
  // Keeping the branches is a decision too: Raayonit not listing them is not reported again.
  const change = snap.data()!
  const card = change.kind === 'added' ? null : await cardOf(db, ref, change)
  await rememberDecision(card, change, change.kind === 'branches_removed' ? 'keep' : null)
  const now = Timestamp.now()
  // A dismissed new business stays dismissed while Raayonit lists the same content (its fingerprint is read back from this row: no resolvedReason).
  await ref.update({ status: 'dismissed', decidedAt: now, decidedBy: actor, ...(change.kind !== 'added' && !card ? { resolvedReason: 'card_missing' } : {}) })
  const duplicates = await closeDuplicatePending(db, changeId, change, 'dismissed', actor, now)
  await releaseOpenLock(db, changeId, change, duplicates)
  return duplicates
}

/**
 * Marks pending "already applied" changes (updated, method_changed) as reviewed, many at once. Anything that needs a decision
 * (a new business, a closure, a branch removal) is left alone, whatever ids were sent. Returns the ids actually changed, for the undo. The card's
 * reviewed hash is written only to a card that exists in this project (never a stub offer created by a merge write).
 */
export async function reviewBusinessChanges(db: Firestore, ids: readonly string[], actor: string): Promise<string[]> {
  const done: string[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const refs = ids.slice(i, i + 200).map((id) => db.collection(BUSINESS_CHANGES_COLLECTION).doc(id))
    const snaps = await db.getAll(...refs)
    const batch = db.batch()
    const now = Timestamp.now()
    for (const [at, snap] of snaps.entries()) {
      const d = snap.data()
      if (!snap.exists || !d || d.status !== 'pending' || !ACKNOWLEDGE_KINDS.includes(String(d.kind))) continue
      batch.update(refs[at]!, { status: 'approved', decidedAt: now, decidedBy: actor })
      const card = typeof d.contentHash === 'string' ? await resolveChangeCard(db, d) : null
      if (card) batch.update(card.ref, { reviewedHashes: FieldValue.arrayUnion(d.contentHash) })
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
    const refs = ids.slice(i, i + 200).map((id) => db.collection(BUSINESS_CHANGES_COLLECTION).doc(id))
    const snaps = await db.getAll(...refs)
    const batch = db.batch()
    for (const [at, snap] of snaps.entries()) {
      const d = snap.data()
      if (!snap.exists || !d || d.status !== 'approved' || d.decidedBy !== actor || !ACKNOWLEDGE_KINDS.includes(String(d.kind))) continue
      batch.update(refs[at]!, { status: 'pending', decidedAt: null, decidedBy: null })
      const card = typeof d.contentHash === 'string' ? await resolveChangeCard(db, d) : null
      if (card) batch.update(card.ref, { reviewedHashes: FieldValue.arrayRemove(d.contentHash) })
      n++
    }
    await batch.commit()
  }
  return n
}
