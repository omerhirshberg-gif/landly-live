// Which tab of Admin > Inventory > Raayonit cards a card belongs to. Pure and client-safe: the list, the API and the tests share it.
//   active   live on the site (published !== false)
//   pending  a new partner the daily sync staged for review (raayonitSyncPending)
//   archive  Raayonit stopped listing it and the daily sync archived it (archivedReason removed_from_raayonit_catalog)
//   hidden   everything else that is not live: drafts, cards an admin removed from the site, partners rejected in review
// Every card is in exactly one tab, so none can disappear from the admin's view.
export const ARCHIVED_REASON = 'removed_from_raayonit_catalog'
export type CardTab = 'active' | 'pending' | 'archive' | 'hidden'
export const CARD_TABS: readonly CardTab[] = ['active', 'pending', 'archive', 'hidden']

export interface TabbableCard { published: boolean; pending?: boolean; archivedReason?: string | null }

export function tabOf(card: TabbableCard): CardTab {
  // An archived card is never "pending": a stale pending flag must not list one card under both Added and Removed.
  if (card.archivedReason === ARCHIVED_REASON && !card.published) return 'archive'
  if (card.pending) return 'pending'
  return card.published ? 'active' : 'hidden'
}

// The admin page groups the four card tabs into one workflow with three places (the "review" place is the list of recorded changes, not cards):
//   new        not on the site yet: staged partners awaiting approval and drafts awaiting publish
//   directory  everything else: live, archived by the sync, and hidden (rejected or replaced by another card)
export type WorkflowTab = 'review' | 'new' | 'directory'
export const WORKFLOW_TABS: readonly WorkflowTab[] = ['review', 'new', 'directory']
export type DirectoryFilter = 'active' | 'archive' | 'hidden'
export const DIRECTORY_FILTERS: readonly DirectoryFilter[] = ['active', 'archive', 'hidden']

export interface WorkflowCard { tab: CardTab; rejected: boolean; superseded: boolean }

/** Where a card sits in the workflow; `filter` is its directory view (null in "new"). */
export function workflowOf(card: WorkflowCard): { tab: 'new' | 'directory'; filter: DirectoryFilter | null } {
  if (card.tab === 'pending') return { tab: 'new', filter: null }
  if (card.tab === 'hidden') return card.rejected || card.superseded ? { tab: 'directory', filter: 'hidden' } : { tab: 'new', filter: null }
  return { tab: 'directory', filter: card.tab }
}

/** The one badge a card shows. */
export type CardBadge = 'live' | 'awaiting' | 'draft' | 'archived' | 'rejected' | 'superseded'
export function cardBadgeOf(card: WorkflowCard): CardBadge {
  if (card.tab === 'active') return 'live'
  if (card.tab === 'pending') return 'awaiting'
  if (card.tab === 'archive') return 'archived'
  return card.superseded ? 'superseded' : card.rejected ? 'rejected' : 'draft'
}
