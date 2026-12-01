import 'server-only'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { BUSINESS_CHANGES_COLLECTION, BUSINESS_CHANGES_OPEN_COLLECTION, type SupplierId } from './types'
import { bareKey, changeFingerprint, isLockedKind, openLockId, suppressionOf } from '../raayonitChangeIdentity'
import type { LiveDirectory, LiveEntry } from '../raayonitLiveDiff'
import type { StructuredChange } from '../raayonitChangeLabels'

// The daily 04:00 Raayonit sync records what changed in the directory into businessChanges/{day_kind_key} and publishes NOTHING.
// An admin approves each change (and only while isRaayonitDisplayEnabled()); approval is what touches the storefront.
//   added            a business now listed that we hold no card for (or an archived one that came back)
//   removed          a card whose business the directory no longer lists
//   method_changed   the business's redemption fingerprint changed (in store / online / by phone, or listing <-> network)
//   updated          a new branch, a phone or a kosher flag drifted from the live directory (raayonitBranchDrift.ts). The sync APPLIES it to the card
//                    (payload.autoApplied) and the row only waits for an admin to mark it reviewed; `after` is the summary
//   branches_removed branches Raayonit no longer lists: the card keeps them until an admin approves the removal (or keeps them for good)

export type ChangeKind = 'added' | 'removed' | 'method_changed' | 'updated' | 'branches_removed'
/** Who found it: the 04:00 run or an admin's manual one. */
export type ChangeSource = 'nightly' | 'manual'
export type ChangeStatus = 'pending' | 'approved' | 'dismissed'

export interface BusinessChange {
  supplierId: SupplierId
  kind: ChangeKind
  key: string
  nameHe: string
  nameEn: string
  before: string | null
  after: string | null
  /** For 'added': the built brand, kept so approval needs no second fetch. For 'removed': the offer id to archive. */
  payload: Record<string, unknown> | null
  day: string
  status: ChangeStatus
  detectedAt: Timestamp
  decidedAt: Timestamp | null
  decidedBy: string | null
  source?: ChangeSource
  /** Stable hash of what changed (raayonitChangeHash.ts): a decided hash is never recorded again. */
  contentHash?: string
  /** Added / removed: what Raayonit listed (raayonitChangeIdentity.ts). An admin's dismissal of the same fingerprint is not recorded again. */
  fingerprint?: string
  /** Set when the row was settled without an admin: card_missing, already_archived, listed_again, already_in_catalog or duplicate. */
  resolvedReason?: string
}

export type MethodSnapshot = Record<string, { nameHe: string; method: string }>

/** in_store plus online/phone when any of the business's rows carries a website or phone, plus how the directory lists it. */
export function methodFingerprint(entry: LiveEntry, live: Pick<LiveDirectory, 'rows'>, rowsOf: (e: LiveEntry) => LiveDirectory['rows']): string {
  const rows = rowsOf(entry)
  const tags = new Set<string>([entry.source])
  if (rows.some((r) => r.website)) tags.add('online')
  if (rows.some((r) => r.phone)) tags.add('phone')
  void live
  return [...tags].sort().join('+')
}

export function snapshotOf(entries: readonly LiveEntry[], fingerprint: (e: LiveEntry) => string): MethodSnapshot {
  return Object.fromEntries(entries.map((e) => [e.key, { nameHe: e.nameHe, method: fingerprint(e) }]))
}

/** A redemption-method change as the structured record the email and the admin tab share. */
export const methodStructured = (m: { key: string; nameHe: string; before: string; after: string }): StructuredChange => ({ businessId: m.key, businessName: m.nameHe, changeType: 'redemption_method', branch: '', before: m.before, after: m.after })

/** Pure: businesses whose fingerprint changed since the last snapshot (only those present in both). */
export function methodChanges(prev: MethodSnapshot | null, next: MethodSnapshot): { key: string; nameHe: string; before: string; after: string }[] {
  if (!prev) return []
  return Object.entries(next).flatMap(([key, v]) => (prev[key] && prev[key]!.method !== v.method ? [{ key, nameHe: v.nameHe || prev[key]!.nameHe, before: prev[key]!.method, after: v.method }] : []))
}

export interface RecordedChange { /** Already carried out by the sync itself (a business that came back on Raayonit's page): recorded as approved. */ autoDecided?: boolean; /** Set for branch-level changes: the dedupe key that outlives an admin's decision. */ contentHash?: string; kind: ChangeKind; key: string; nameHe: string; nameEn?: string; before?: string | null; after?: string | null; payload?: Record<string, unknown> | null }

/** Kinds the sync applies itself and records as already decided. */
export const AUTO_APPLIED_KINDS: readonly ChangeKind[] = ['updated', 'method_changed']
export const AUTO_APPLIED_BY = 'auto-applied'

const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80)

/** Every earlier row of this business, under either form of its key ('l-1' and 'raayonit:l-1'): a query by key, never a scan of the newest rows. */
export async function priorRowsOf(db: Firestore, key: string): Promise<{ id: string; data: FirebaseFirestore.DocumentData }[]> {
  const forms = [...new Set([bareKey(key), `raayonit:${bareKey(key)}`])]
  const snaps = await Promise.all(forms.map((k) => db.collection(BUSINESS_CHANGES_COLLECTION).where('key', '==', k).get()))
  const seen = new Set<string>()
  return snaps.flatMap((s) => s.docs).filter((d) => !seen.has(d.id) && !!seen.add(d.id)).map((d) => ({ id: d.id, data: d.data() }))
}

/**
 * Writes the changes as pending, idempotently. Returns how many are new.
 *   added / removed   at most ONE waits per business: its row and businessChangesOpen/{kind}_{key} are written in one transaction, and a row whose
 *                     lock is held by a change still pending is skipped (a manual run, the nightly run and a mirrored row can never stack up).
 *                     The same content an admin dismissed is not recorded again (raayonitChangeIdentity.ts, changeFingerprint).
 *   branch changes    identified by their hash, whatever its status: once decided, never recorded again.
 *   updated           an identical summary is recorded once.
 */
export async function recordBusinessChanges(db: Firestore, day: string, changes: readonly RecordedChange[], now: Timestamp = Timestamp.now(), supplierId: SupplierId = 'raayonit', source: ChangeSource = 'nightly'): Promise<{ created: number; fresh: RecordedChange[]; suppressed: { kind: ChangeKind; key: string; why: 'pending' | 'dismissed' }[] }> {
  const others = changes.filter((c) => !isLockedKind(c.kind))
  const known = others.length ? await db.collection(BUSINESS_CHANGES_COLLECTION).orderBy('detectedAt', 'desc').limit(1000).get() : null
  const docs = known?.docs ?? []
  const seen = new Set(docs.filter((d) => d.data().supplierId === supplierId && (d.data().status === 'pending' || d.data().kind === 'updated')).map((d) => `${d.data().kind}|${d.data().key}|${d.data().kind === 'updated' ? d.data().after : ''}`))
  const hashSeen = new Set(docs.filter((d) => d.data().supplierId === supplierId && typeof d.data().contentHash === 'string').map((d) => `${d.data().kind}|${d.data().key}|${d.data().contentHash}`))
  let created = 0
  const fresh: RecordedChange[] = []
  const suppressed: { kind: ChangeKind; key: string; why: 'pending' | 'dismissed' }[] = []
  for (const c of changes) {
    const ref = db.collection(BUSINESS_CHANGES_COLLECTION).doc(`${day}_${c.kind}_${safeId(c.key)}`)
    // Routine updates the sync already wrote to the card (phones, kosher flags, new branches, the redemption method) are history, not a decision:
    // they go straight to the "applied automatically" log and never wait in the review table.
    const autoApplied = AUTO_APPLIED_KINDS.includes(c.kind)
    const row = (): BusinessChange => ({
      supplierId, kind: c.kind, key: c.key, nameHe: c.nameHe, nameEn: c.nameEn ?? '', before: c.before ?? null, after: c.after ?? null, payload: c.payload ?? null,
      day, status: c.autoDecided || autoApplied ? 'approved' : 'pending', detectedAt: now, decidedAt: c.autoDecided || autoApplied ? now : null, decidedBy: c.autoDecided ? 'auto-revive' : autoApplied ? AUTO_APPLIED_BY : null, source,
      ...(c.contentHash ? { contentHash: c.contentHash } : {}),
      ...(isLockedKind(c.kind) ? { fingerprint: changeFingerprint(c.kind, c.key, c.nameHe, c.payload) } : {}),
    })
    if (isLockedKind(c.kind)) {
      const why = suppressionOf({ kind: c.kind, key: c.key, nameHe: c.nameHe, payload: c.payload }, (await priorRowsOf(db, c.key)).map((r) => r.data))
      // An auto-decided row (a business that came back on its own) is history, not a decision: it is written even beside a pending one.
      if (why && !c.autoDecided) { suppressed.push({ kind: c.kind, key: c.key, why }); continue }
      const lockRef = db.collection(BUSINESS_CHANGES_OPEN_COLLECTION).doc(openLockId(c.kind, c.key))
      const wrote = await db.runTransaction(async (tx) => {
        const [mine, lock] = await Promise.all([tx.get(ref), tx.get(lockRef)])
        if (mine.exists) return false
        const holder = lock.exists ? String(lock.data()?.changeId ?? '') : ''
        if (holder && !c.autoDecided) {
          const held = await tx.get(db.collection(BUSINESS_CHANGES_COLLECTION).doc(holder))
          if (held.exists && held.data()?.status === 'pending') return false
        }
        tx.set(ref, row())
        if (!c.autoDecided) tx.set(lockRef, { changeId: ref.id, kind: c.kind, key: c.key, supplierId, at: now })
        return true
      })
      if (!wrote) { suppressed.push({ kind: c.kind, key: c.key, why: 'pending' }); continue }
      created++
      fresh.push(c)
      continue
    }
    if (c.contentHash ? hashSeen.has(`${c.kind}|${c.key}|${c.contentHash}`) : seen.has(`${c.kind}|${c.key}|${c.kind === 'updated' ? (c.after ?? '') : ''}`)) continue
    try {
      await ref.create(row())
      created++
      fresh.push(c)
      if (c.contentHash) hashSeen.add(`${c.kind}|${c.key}|${c.contentHash}`)
    } catch { /* already recorded today */ }
  }
  return { created, fresh, suppressed }
}

/** Frees businessChangesOpen for a decided change, when the lock is still that change's (or one of `alsoIds`, its closed duplicates). */
export async function releaseOpenLock(db: Firestore, changeId: string, change: { kind?: unknown; key?: unknown }, alsoIds: readonly string[] = []): Promise<void> {
  if (typeof change.kind !== 'string' || typeof change.key !== 'string' || !isLockedKind(change.kind)) return
  const ref = db.collection(BUSINESS_CHANGES_OPEN_COLLECTION).doc(openLockId(change.kind, change.key))
  const lock = await ref.get()
  if (lock.exists && [changeId, ...alsoIds].includes(String(lock.data()?.changeId ?? ''))) await ref.delete()
}

/**
 * Closes the other pending rows of the same kind on the same business once one is decided (rows recorded on earlier nights, before the open lock
 * existed). They take the same status, marked as duplicates, so the business leaves the review list in one step. Returns their ids.
 */
export async function closeDuplicatePending(db: Firestore, changeId: string, change: { kind?: unknown; key?: unknown }, status: 'approved' | 'dismissed', actor: string, at: Timestamp = Timestamp.now()): Promise<string[]> {
  if (typeof change.kind !== 'string' || typeof change.key !== 'string' || !isLockedKind(change.kind)) return []
  const siblings = (await priorRowsOf(db, change.key)).filter((r) => r.id !== changeId && r.data.kind === change.kind && r.data.status === 'pending' && r.data.supplierId === 'raayonit')
  for (const s of siblings) await db.collection(BUSINESS_CHANGES_COLLECTION).doc(s.id).update({ status, decidedAt: at, decidedBy: actor, resolvedReason: 'duplicate' })
  return siblings.map((s) => s.id)
}

export const SNAPSHOT_DOC = ['system_config', 'raayonit_directory_snapshot'] as const
