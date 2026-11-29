import { MODAL_TTL_MS, modalIsFresh } from '../../../lib/offers/raayonitFilterMemory'

// An open sheet's category pill and search, kept for the trip into one business's screen and back (web: sessionStorage in lib/offers/findBusinessMemory.ts).
// In memory only, one ticket for one voucher per sheet: written when the member opens a business's full screen, read when the pass mounts, dropped by closing the sheet (X, scrim, swipe),
// after MODAL_TTL_MS, and by an app restart. "Find your business" and the brand strip's "Search brands" sheet each have their own store.
export interface FindBusinessTicket { voucherId: string; categoryId: string; query: string; savedAt: number }

export function createTicketStore() {
  let ticket: FindBusinessTicket | null = null
  return {
    remember: (voucherId: string, categoryId: string, query: string, now: number = Date.now()): void => { ticket = { voucherId, categoryId, query, savedAt: now } },
    clear: (): void => { ticket = null },
    /** This voucher's ticket if it is still fresh. Reading never consumes it; closing the sheet clears it. */
    peek: (voucherId: string, now: number = Date.now()): FindBusinessTicket | null => {
      if (ticket && !modalIsFresh(ticket, now)) ticket = null
      return ticket && ticket.voucherId === voucherId ? ticket : null
    },
  }
}

const findBusiness = createTicketStore()
export const rememberFindBusinessTicket = findBusiness.remember
export const clearFindBusinessTicket = findBusiness.clear
export const peekFindBusinessTicket = findBusiness.peek
export { MODAL_TTL_MS }
