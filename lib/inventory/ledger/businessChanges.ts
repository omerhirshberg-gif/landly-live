import 'server-only'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { BUSINESS_CHANGES_COLLECTION, type SupplierId } from './types'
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

const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80)

/** Writes the changes as pending, idempotently (the same change on the same day is written once). Returns how many are new. */
export async function recordBusinessChanges(db: Firestore, day: string, changes: readonly RecordedChange[], now: Timestamp = Timestamp.now(), supplierId: SupplierId = 'raayonit', source: ChangeSource = 'nightly'): Promise<{ created: number; fresh: RecordedChange[] }> {
  // A change still waiting for review is never recorded a second day (a card the sync cannot archive by itself would otherwise come back every night),
  // and an identical "updated" summary is recorded once.
  const known = await db.collection(BUSINESS_CHANGES_COLLECTION).orderBy('detectedAt', 'desc').limit(1000).get()
  const seen = new Set(known.docs.filter((d) => d.data().supplierId === supplierId && (d.data().status === 'pending' || d.data().kind === 'updated')).map((d) => `${d.data().kind}|${d.data().key}|${d.data().kind === 'updated' ? d.data().after : ''}`))
  // A branch-level change is identified by its hash, whatever its status: once an admin approved or dismissed it, it is not recorded again.
  const hashSeen = new Set(known.docs.filter((d) => d.data().supplierId === supplierId && typeof d.data().contentHash === 'string').map((d) => `${d.data().kind}|${d.data().key}|${d.data().contentHash}`))
  let created = 0
  const fresh: RecordedChange[] = []
  for (const c of changes) {
    if (c.contentHash ? hashSeen.has(`${c.kind}|${c.key}|${c.contentHash}`) : seen.has(`${c.kind}|${c.key}|${c.kind === 'updated' ? (c.after ?? '') : ''}`)) continue
    const ref = db.collection(BUSINESS_CHANGES_COLLECTION).doc(`${day}_${c.kind}_${safeId(c.key)}`)
    try {
      await ref.create({
        supplierId, kind: c.kind, key: c.key, nameHe: c.nameHe, nameEn: c.nameEn ?? '', before: c.before ?? null, after: c.after ?? null, payload: c.payload ?? null,
        day, status: c.autoDecided ? 'approved' : 'pending', detectedAt: now, decidedAt: c.autoDecided ? now : null, decidedBy: c.autoDecided ? 'auto-revive' : null, source, ...(c.contentHash ? { contentHash: c.contentHash } : {}),
      } satisfies BusinessChange)
      created++
      fresh.push(c)
      if (c.contentHash) hashSeen.add(`${c.kind}|${c.key}|${c.contentHash}`)
    } catch { /* already recorded today */ }
  }
  return { created, fresh }
}

export const SNAPSHOT_DOC = ['system_config', 'raayonit_directory_snapshot'] as const
