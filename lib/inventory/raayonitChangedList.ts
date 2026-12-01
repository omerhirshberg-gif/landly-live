// Admin > Inventory > Raayonit cards > Changed businesses: the chronological log of businesses the sync found Added, Removed or Updated.
// Pure and client-safe: the admin API, the panel and the tests share it.
import { legacyChanges, parseStructuredChanges, summaryCount, type StructuredChange } from './raayonitChangeLabels'

export type ChangedGroup = 'added' | 'removed' | 'updated'
export type ChangedSource = 'nightly' | 'manual'

/** The three groups the tab shows. A redemption-method change counts as an update. */
export const changedGroupOf = (kind: string): ChangedGroup => (kind === 'added' ? 'added' : kind === 'removed' ? 'removed' : 'updated')

/**
 * The one state a change is in, so a card shows ONE badge and its actions follow from it.
 *   new_business     a business Raayonit lists that we hold no card for: waits for an approval to publish or stage it
 *   business_closed  a business Raayonit dropped: waits for an approval to archive the card
 *   branch_removal   branches Raayonit dropped: the card keeps them until approved (or kept for good)
 *   auto_applied     a phone, kosher flag or new branch the sync already wrote to the live card: only "Mark reviewed" is left
 *   method_changed   how the business is redeemed changed: noted, "Mark reviewed" is left
 *   noted            an update recorded before the sync applied changes itself: the card was not touched, "Mark reviewed" is left
 *   reviewed         approved or dismissed: out of the review list
 */
export type ReviewState = 'new_business' | 'business_closed' | 'branch_removal' | 'auto_applied' | 'method_changed' | 'noted' | 'reviewed'
/** States that need an explicit decision (approve or keep); the others only need to be marked reviewed. */
export const DECISION_STATES: readonly ReviewState[] = ['new_business', 'business_closed', 'branch_removal']
export const isDecisionState = (s: ReviewState) => DECISION_STATES.includes(s)

export function reviewStateOf(kind: string, status: 'pending' | 'approved' | 'dismissed', autoApplied: boolean): ReviewState {
  if (status !== 'pending') return 'reviewed'
  if (kind === 'added') return 'new_business'
  if (kind === 'removed') return 'business_closed'
  if (kind === 'branches_removed') return 'branch_removal'
  if (kind === 'method_changed') return 'method_changed'
  return autoApplied ? 'auto_applied' : 'noted'
}

export type ReviewFilter = 'all' | 'applied' | 'approval' | 'noted'
export const REVIEW_FILTERS: readonly ReviewFilter[] = ['all', 'approval', 'applied', 'noted']
export const filterOfState = (s: ReviewState): ReviewFilter => (isDecisionState(s) ? 'approval' : s === 'auto_applied' ? 'applied' : 'noted')

export interface ChangedChain { parent: string; parentEn: string; role: 'parent' | 'child'; others: string[] }

export interface ChangedRow {
  /** One state, one badge (see ReviewState). */
  state: ReviewState
  /** The sync already wrote this change to the live card. */
  autoApplied: boolean
  /** Set by the API: the group this business belongs to (ADAM HOTELS and its hotels), and the ids of the group's other changes waiting for the same decision. */
  chain?: ChangedChain
  linkedIds?: string[]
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
  /** Set by the API for a branch removal: the card's branches now, and which leave or stay on approval (null: the card is not in this project). */
  branchDiff?: { current: number; removed: string[]; remaining: string[] } | null
  /** The row was settled without touching a card, because the card is gone from this project. */
  cardMissing?: boolean
  /** Added: the business was in our catalogue before (an archived card it comes back on), so it is "back", not "new". */
  returning?: boolean
  /** Settled by the sync without an admin (raayonitStaleChanges.ts): why. card_missing shows through cardMissing. */
  settledReason?: SettledReason
  /** Set by the API on a pending row: on how many nights this business was recorded with the same kind (1 = tonight only). */
  nights?: number
}

export type SettledReason = 'already_archived' | 'listed_again' | 'already_in_catalog' | 'redundant_network' | 'network_member' | 'duplicate'
const SETTLED_REASONS: readonly string[] = ['already_archived', 'listed_again', 'already_in_catalog', 'redundant_network', 'network_member', 'duplicate']
/** The key a change is grouped by across nights: its kind and its business, whichever form of the key it was stored under. */
export const businessGroupKey = (kind: string, key: string): string => `${kind}|${key.replace(/^raayonit:/, '')}`

/** One businessChanges document as a row. The source of an old change that predates the field reads as nightly (the only run that recorded then). */
export function changedRowOf(id: string, d: Record<string, unknown>, at: string | null): ChangedRow {
  const kind = String(d.kind ?? '')
  const payload = (d.payload && typeof d.payload === 'object' ? d.payload : {}) as { details?: unknown; known?: unknown; changes?: unknown; autoApplied?: unknown; revived?: unknown; reuseOfferId?: unknown }
  const group = changedGroupOf(kind)
  const details = Array.isArray(payload.details) ? payload.details.filter((x): x is string => typeof x === 'string') : []
  const after = typeof d.after === 'string' ? d.after : ''
  const before = typeof d.before === 'string' ? d.before : ''
  const stored = parseStructuredChanges(payload.changes)
  // A row recorded before structured records existed is read back from its English detail lines (no migration).
  const legacy = group === 'updated' && stored.length === 0 && kind !== 'method_changed' && kind !== 'branches_removed' ? legacyChanges({ key: String(d.key ?? ''), nameHe: String(d.nameHe ?? ''), details }) : []
  const methodChange: StructuredChange[] = kind === 'method_changed' ? [{ businessId: String(d.key ?? ''), businessName: String(d.nameHe ?? ''), changeType: 'redemption_method', branch: '', before: before === '-' ? '' : before, after: after === '-' ? '' : after }] : []
  const status: ChangedRow['status'] = d.status === 'approved' || d.status === 'dismissed' ? d.status : 'pending'
  const autoApplied = payload.autoApplied === true
  return {
    state: reviewStateOf(kind, status, autoApplied), autoApplied,
    id, group, kind, nameHe: String(d.nameHe ?? ''), nameEn: String(d.nameEn ?? ''),
    details: kind === 'method_changed' ? [`redemption: ${before || '-'} -> ${after || '-'}`] : details,
    changes: stored.length ? stored : legacy.length ? legacy : methodChange,
    omitted: legacy.length ? Math.max(0, summaryCount(after) - legacy.length) : 0,
    summary: group === 'updated' && (kind === 'updated' || kind === 'branches_removed') ? after : group === 'added' ? (payload.known === true ? 'known' : 'review') : '',
    source: d.source === 'manual' ? 'manual' : 'nightly',
    status,
    at,
    ...(d.resolvedReason === 'card_missing' ? { cardMissing: true } : {}),
    ...(typeof d.resolvedReason === 'string' && SETTLED_REASONS.includes(d.resolvedReason) ? { settledReason: d.resolvedReason as SettledReason } : {}),
    ...(kind === 'added' && (payload.revived === true || (typeof payload.reuseOfferId === 'string' && payload.reuseOfferId !== '')) ? { returning: true } : {}),
  }
}

/**
 * Each pending added/removed row with the number of nights its business was recorded that way: the pending rows and the older rows closed as its
 * duplicates. Pure: the API passes the rows it read.
 */
export function withNights(rows: readonly ChangedRow[], keyOf: (id: string) => string): ChangedRow[] {
  const days = new Map<string, Set<string>>()
  for (const r of rows) {
    if ((r.kind !== 'added' && r.kind !== 'removed') || (r.status !== 'pending' && r.settledReason !== 'duplicate')) continue
    const g = businessGroupKey(r.kind, keyOf(r.id))
    days.set(g, (days.get(g) ?? new Set()).add((r.at ?? r.id).slice(0, 10)))
  }
  return rows.map((r) => (r.status === 'pending' && (r.kind === 'added' || r.kind === 'removed') ? { ...r, nights: days.get(businessGroupKey(r.kind, keyOf(r.id)))?.size ?? 1 } : r))
}

/** Newest first. */
export const sortChanged = (rows: readonly ChangedRow[]): ChangedRow[] => [...rows].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))

/** The translation key of a failed row action, from the HTTP status and the server's (English) message: never a raw Firestore error. */
export type RowErrorKey = 'rc.rv.err.displayOff' | 'rc.rv.err.decided' | 'rc.rv.err.notFound' | 'rc.rv.err.network' | 'rc.rv.err.generic'
export function rowErrorKey(status: number | null, message = ''): RowErrorKey {
  if (status === null) return 'rc.rv.err.network'
  if (status === 409 && /switched off|display/i.test(message)) return 'rc.rv.err.displayOff'
  if (status === 409) return 'rc.rv.err.decided'
  if (status === 404) return 'rc.rv.err.notFound'
  return 'rc.rv.err.generic'
}

/** A linked change the server could not decide (POST /api/admin/inventory/changes `failed`). */
export interface LinkedRowFailure { id: string; status: number; error: string }
/** The `failed` list of a decision answer, made safe (anything malformed is dropped; an older server sends none). */
export function linkedFailures(raw: unknown): LinkedRowFailure[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((f) => {
    const o = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>
    return typeof o.id === 'string' && o.id ? [{ id: o.id, status: typeof o.status === 'number' ? o.status : 500, error: typeof o.error === 'string' ? o.error : '' }] : []
  })
}
