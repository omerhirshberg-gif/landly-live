// Admin > Inventory > Raayonit cards > Changed businesses: the chronological log of businesses the sync found Added, Removed or Updated.
// Pure and client-safe: the admin API, the panel and the tests share it.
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
  /** Updated: the short summary ("branches +1, phones 2"). */
  summary: string
  source: ChangedSource
  status: 'pending' | 'approved' | 'dismissed'
  at: string | null
}

/** One businessChanges document as a row. The source of an old change that predates the field reads as nightly (the only run that recorded then). */
export function changedRowOf(id: string, d: Record<string, unknown>, at: string | null): ChangedRow {
  const kind = String(d.kind ?? '')
  const payload = (d.payload && typeof d.payload === 'object' ? d.payload : {}) as { details?: unknown; known?: unknown }
  const group = changedGroupOf(kind)
  const details = Array.isArray(payload.details) ? payload.details.filter((x): x is string => typeof x === 'string') : []
  const after = typeof d.after === 'string' ? d.after : ''
  const before = typeof d.before === 'string' ? d.before : ''
  return {
    id, group, kind, nameHe: String(d.nameHe ?? ''), nameEn: String(d.nameEn ?? ''),
    details: kind === 'method_changed' ? [`redemption: ${before || '-'} -> ${after || '-'}`] : details,
    summary: group === 'updated' && kind === 'updated' ? after : group === 'added' ? (payload.known === true ? 'known' : 'review') : '',
    source: d.source === 'manual' ? 'manual' : 'nightly',
    status: d.status === 'approved' || d.status === 'dismissed' ? d.status : 'pending',
    at,
  }
}

/** Newest first. */
export const sortChanged = (rows: readonly ChangedRow[]): ChangedRow[] => [...rows].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
