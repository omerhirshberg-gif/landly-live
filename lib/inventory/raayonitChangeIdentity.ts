// Which recorded Raayonit changes are "the same change", so one business never waits in review twice. Pure and client-safe (no I/O).
//   openLockId          businessChangesOpen/{kind}_{key}: the one pending change of that kind on that business (created in the same transaction
//                       as the businessChanges row, removed when the row is decided).
//   changeFingerprint   what Raayonit actually lists for the business (normalised name, branch addresses, phones, kosher flags). A new business an
//                       admin dismissed stays dismissed while this stays the same; a real change on Raayonit's side records it again.
//   isAdminDismissal    a row an admin dismissed (not one the sync settled by itself, which never suppresses anything).
import { textHash } from './raayonitChangeHash'
import { identityNorm } from './raayonitIdentity'
import { canonicalBrandNameHe } from './raayonitSanitize'

/** Kinds that need an explicit decision per business and so hold an open lock. */
export const LOCKED_KINDS: readonly string[] = ['added', 'removed']
export const isLockedKind = (kind: string): boolean => LOCKED_KINDS.includes(kind)

/** The business part of a change key, without the `raayonit:` prefix ('added' rows store `l-2829`, 'removed' rows `raayonit:l-2829`). */
export const bareKey = (key: string): string => key.replace(/^raayonit:/, '')
const safeId = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80)
export const openLockId = (kind: string, key: string): string => `${kind}_${safeId(bareKey(key))}`

type Payload = Record<string, unknown> | null | undefined
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const squash = (s: string) => identityNorm(s).replace(/,/g, '')
const digits = (s: string) => s.replace(/\D+/g, '')

/**
 * The content fingerprint of an 'added' or 'removed' change, from its own row (so rows recorded before fingerprints existed are compared too).
 * Added: the business's stored name and, per branch, address, phone digits and kosher flag, in a fixed order. Removed: the card it would archive.
 */
export function changeFingerprint(kind: string, key: string, nameHe: string, payload: Payload): string {
  if (kind === 'removed') return textHash(['removed', bareKey(key), str(payload?.offerId), str(payload?.sourceKey)].join('|'))
  const brand = (payload?.brand && typeof payload.brand === 'object' ? payload.brand : {}) as { nameHe?: unknown; branches?: unknown }
  const branches = Array.isArray(brand.branches) ? (brand.branches as Record<string, unknown>[]) : []
  const lines = branches.map((b) => [squash(str(b.address) || str(b.name)), digits(str(b.phone)), b.kosher === true ? 'k' : ''].join('/')).sort()
  return textHash([kind, bareKey(key), squash(canonicalBrandNameHe(str(brand.nameHe) || nameHe)), ...lines].join('|'))
}

export interface ChangeRowLike { kind?: unknown; key?: unknown; nameHe?: unknown; status?: unknown; supplierId?: unknown; payload?: unknown; resolvedReason?: unknown; decidedBy?: unknown }

/** Dismissed by an admin (or mirrored from the other environment's admin). Rows the sync settled carry a resolvedReason and never count. */
export const isAdminDismissal = (row: ChangeRowLike): boolean => row.status === 'dismissed' && !row.resolvedReason

export const fingerprintOfRow = (row: ChangeRowLike): string =>
  changeFingerprint(str(row.kind), str(row.key), str(row.nameHe), (row.payload && typeof row.payload === 'object' ? row.payload : null) as Payload)

/**
 * Why a new change must not be recorded, given every earlier row of the same kind on the same business, or null when it is new.
 *   pending      one is still waiting for a decision
 *   dismissed    an admin dismissed the same content
 */
export function suppressionOf(change: { kind: string; key: string; nameHe: string; payload?: Payload }, prior: readonly ChangeRowLike[]): 'pending' | 'dismissed' | null {
  const same = prior.filter((r) => r.kind === change.kind && bareKey(str(r.key)) === bareKey(change.key) && (r.supplierId === undefined || r.supplierId === 'raayonit'))
  if (same.some((r) => r.status === 'pending')) return 'pending'
  const fp = changeFingerprint(change.kind, change.key, change.nameHe, change.payload)
  if (same.some((r) => isAdminDismissal(r) && fingerprintOfRow(r) === fp)) return 'dismissed'
  return null
}
