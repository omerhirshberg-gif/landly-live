import { MODAL_TTL_MS, modalIsFresh, type RememberedModal } from '../../../lib/offers/raayonitFilterMemory'

// The open "Show all" category sheet, kept for the trip into one of its businesses and back (web: sessionStorage in lib/offers/raayonitFilterMemory.ts).
// In memory only: the ticket is written when the sheet opens and again when a business is tapped; when the Raayonit tab comes back into focus the same sheet reopens,
// search and category pill included. Dropped by closing the sheet (X, scrim, swipe), after MODAL_TTL_MS, and by an app restart.
let ticket: RememberedModal | null = null

export const rememberModalTicket = (showAllCategoryId: string, showAllSearch: string, showAllSub = 'all', now: number = Date.now()): void => { ticket = { showAllCategoryId, showAllSearch, showAllSub, savedAt: now } }
export const clearModalTicket = (): void => { ticket = null }

/** The ticket if it is still fresh. Reading never consumes it (the tab can focus or remount more than once on the way back); closing the sheet clears it. */
export function peekModalTicket(now: number = Date.now()): RememberedModal | null {
  if (ticket && !modalIsFresh(ticket, now)) ticket = null
  return ticket
}
export { MODAL_TTL_MS }
