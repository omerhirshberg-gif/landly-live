// Admin > Inventory > Raayonit cards > Changed businesses: the chronological log of businesses the sync found Added, Removed or Updated.
// Pure and client-safe: the admin API, the panel and the tests share it.
import { legacyChanges, parseStructuredChanges, summaryCount, type StructuredChange } from './raayonitChangeLabels'

export type ChangedGroup = 'added' | 'removed' | 'updated'
export type ChangedSource = 'nightly' | 'manual'

/** The three groups the tab shows. A redemption-method change counts as an update. */
export const changedGroupOf = (kind: string): ChangedGroup => (kind === 'added' ? 'added' : kind === 'removed' ? 'removed' : 'updated')

export interface ChangedRow {
  id: string
  group: ChangedGroup
  kind: string
  nameHe: string
  nameEn: string
  /** Updated: what drifted, as field-level lines (English, technical). Added: whether it publishes on approval. Removed: empty. */
  details: string[]
  /** Updated: the same changes as language-neutral records (render with describeChange); empty for a change recorded before they existed. */
  changes: StructuredChange[]
  /** Updated from a legacy row that listed fewer lines than its summary counts: how many are not shown. */
  omitted: number
  /** Updated: the short summary ("branches +1, phones 2"). */
  summary: string
  source: ChangedSource
  status: 'pending' | 'approved' | 'dismissed'
  at: string | null
}

/** One businessChanges document as a row. The source of an old change that predates the field reads as nightly (the only run that recorded then). */
export function changedRowOf(id: string, d: Record<string, unknown>, at: string | null): ChangedRow {
  const kind = String(d.kind ?? '')
  const payload = (d.payload && typeof d.payload === 'object' ? d.payload : {}) as { details?: unknown; known?: unknown; changes?: unknown }
  const group = changedGroupOf(kind)
  const details = Array.isArray(payload.details) ? payload.details.filter((x): x is string => typeof x === 'string') : []
  const after = typeof d.after === 'string' ? d.after : ''
  const before = typeof d.before === 'string' ? d.before : ''
  const stored = parseStructuredChanges(payload.changes)
  // A row recorded before structured records existed is read back from its English detail lines (no migration).
  const legacy = group === 'updated' && stored.length === 0 && kind !== 'method_changed' ? legacyChanges({ key: String(d.key ?? ''), nameHe: String(d.nameHe ?? ''), details }) : []
  const methodChange: StructuredChange[] = kind === 'method_changed' ? [{ businessId: String(d.key ?? ''), businessName: String(d.nameHe ?? ''), changeType: 'redemption_method', branch: '', before: before === '-' ? '' : before, after: after === '-' ? '' : after }] : []
  return {
    id, group, kind, nameHe: String(d.nameHe ?? ''), nameEn: String(d.nameEn ?? ''),
    details: kind === 'method_changed' ? [`redemption: ${before || '-'} -> ${after || '-'}`] : details,
    changes: stored.length ? stored : legacy.length ? legacy : methodChange,
    omitted: legacy.length ? Math.max(0, summaryCount(after) - legacy.length) : 0,
    summary: group === 'updated' && kind === 'updated' ? after : group === 'added' ? (payload.known === true ? 'known' : 'review') : '',
    source: d.source === 'manual' ? 'manual' : 'nightly',
    status: d.status === 'approved' || d.status === 'dismissed' ? d.status : 'pending',
    at,
  }
}

/** Newest first. */
export const sortChanged = (rows: readonly ChangedRow[]): ChangedRow[] => [...rows].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
