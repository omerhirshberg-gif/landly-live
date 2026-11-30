// Durable identity of a Raayonit change, so an admin's decision sticks. Pure and client-safe (no crypto, no I/O).
//   changeHash   one stable hash of what changed (type, branch, before, after), independent of order and of casing or spacing.
//   branchLockId a short, Firestore-safe id for one branch address (the key of offers.branchLocks).
// The nightly sync skips a change whose hash an admin already approved or dismissed; only a genuinely different diff gets recorded again.
import type { StructuredChange } from './raayonitChangeLabels'

/** 32-bit FNV-1a, twice with different seeds, as 16 hex characters. */
export function textHash(text: string): string { return fnv(text) }
function fnv(text: string): string {
  let a = 0x811c9dc5
  let b = 0x9747b28c
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

const squash = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.‎‏'"׳״,]/g, '').replace(/\s+/g, ' ').trim()

export function changeHash(changes: readonly Pick<StructuredChange, 'changeType' | 'branch' | 'before' | 'after'>[]): string {
  const lines = changes.map((c) => [c.changeType, squash(c.branch), squash(c.before), squash(c.after)].join('|')).sort()
  return fnv(lines.join('\n'))
}

/** The key of a branch inside offers.branchLocks. */
export const branchLockId = (addrKey: string): string => `b${fnv(addrKey)}`

export type BranchLock = 'keep' | 'removed'
