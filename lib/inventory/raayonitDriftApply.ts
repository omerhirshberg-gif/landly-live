import 'server-only'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { driftChange, splitDrift, type BranchDriftEntry } from './raayonitBranchDrift'
import { changeHash } from './raayonitChangeHash'
import { applySafeDrift, branchCounters } from './raayonitSafeApply'
import type { RecordedChange } from './ledger/businessChanges'

// Turns the nightly branch drift into (1) the safe changes written to the cards and (2) the records an admin sees.
//   safe     a phone, a kosher flag or a new branch: applied to the card now, recorded as "updated" with payload.autoApplied for one-click review
//   removal  branches Raayonit dropped: recorded as "branches_removed" and left on the card until an admin approves
// A change whose hash the card already lists in `reviewedHashes` is not recorded again (the safe part is still applied).

const CHUNK = 200

export function driftRecords(entries: readonly BranchDriftEntry[], reviewed: ReadonlyMap<string, ReadonlySet<string>>): { records: RecordedChange[]; safe: BranchDriftEntry[] } {
  const records: RecordedChange[] = []
  const safe: BranchDriftEntry[] = []
  for (const e of entries) {
    const seen = reviewed.get(e.offerId ?? '') ?? new Set<string>()
    const { safe: s, removal: r } = splitDrift(e)
    if (s) {
      const c = driftChange(s)
      const hash = changeHash(c.changes)
      safe.push(s)
      if (!seen.has(hash)) records.push({ kind: 'updated', key: `raayonit:${e.key}`, nameHe: e.nameHe, after: c.summary, contentHash: hash, payload: { details: c.details, changes: c.changes, offerId: e.offerId ?? null, autoApplied: true } })
    }
    if (r) {
      const c = driftChange(r)
      const hash = changeHash(c.changes)
      if (!seen.has(hash)) records.push({ kind: 'branches_removed', key: `raayonit:${e.key}`, nameHe: e.nameHe, after: c.summary, contentHash: hash, payload: { details: c.details, changes: c.changes, offerId: e.offerId ?? null, addresses: r.missing.map((m) => m.address) } })
    }
  }
  return { records, safe }
}

/** Writes the safe part of each drift to its card. Returns how many cards changed. */
export async function applySafeToCards(db: Firestore, safe: readonly BranchDriftEntry[]): Promise<number> {
  const targets = safe.filter((e) => e.offerId)
  let applied = 0
  for (let i = 0; i < targets.length; i += CHUNK) {
    const slice = targets.slice(i, i + CHUNK)
    const snaps = await db.getAll(...slice.map((e) => db.collection('offers').doc(e.offerId!)))
    const batch = db.batch()
    slice.forEach((e, j) => {
      const snap = snaps[j]
      if (!snap?.exists) return
      const current = Array.isArray(snap.data()!.branches) ? (snap.data()!.branches as Record<string, unknown>[]) : []
      const branches = applySafeDrift(current, e, e.nameHe)
      batch.update(snap.ref, { branches, ...branchCounters(branches), raayonitAutoSyncedAt: Timestamp.now() })
      applied++
    })
    await batch.commit()
  }
  return applied
}
