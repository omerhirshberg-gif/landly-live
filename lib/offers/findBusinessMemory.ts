import { isReloadNavigation, MODAL_TTL_MS, modalIsFresh, pageLoadId } from './raayonitFilterMemory'

/**
 * The open popup's category pill and search, kept for the trip into one business's page and back (that page leaves the pass, and Back remounts it): "Find your business"
 * and the brand strip's "Search brands" sheet each keep their own. A ticket per voucher in sessionStorage: written only when the member follows a business to its page,
 * read when the pass mounts, dropped by closing the popup (X, backdrop, Escape), by a refresh or a real unload, and after MODAL_TTL_MS.
 * Native keeps the same ticket in memory (landly-mobile/src/lib/findBusinessMemory.ts).
 */
export interface TripTicket { voucherId: string; categoryId: string; query: string; savedAt: number; doc?: number }
export type FindBusinessTicket = TripTicket

export function createTripMemory(key: string) {
  const clear = (): void => {
    try { sessionStorage.removeItem(key) } catch { /* nothing to clear */ }
  }
  const remember = (t: { voucherId: string; categoryId: string; query: string }, now: number = Date.now()): void => {
    try { sessionStorage.setItem(key, JSON.stringify({ ...t, savedAt: now, doc: pageLoadId() } satisfies TripTicket)) } catch { /* private mode: the popup simply stays closed on return */ }
  }
  /** This voucher's ticket, or null: another voucher's, a stale, malformed or refresh-era ticket all read as none. Reading never consumes it (the pass can mount more than once on the way back). */
  const read = (voucherId: string, now: number = Date.now()): TripTicket | null => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Partial<TripTicket> | null
      if (!raw || typeof raw.voucherId !== 'string' || typeof raw.savedAt !== 'number') { clear(); return null }
      const m: TripTicket = { voucherId: raw.voucherId, categoryId: typeof raw.categoryId === 'string' && raw.categoryId ? raw.categoryId : 'all', query: typeof raw.query === 'string' ? raw.query : '', savedAt: raw.savedAt, doc: typeof raw.doc === 'number' ? raw.doc : undefined }
      if (!modalIsFresh(m, now)) { clear(); return null }
      if (m.doc !== pageLoadId() && isReloadNavigation()) { clear(); return null }
      return m.voucherId === voucherId ? m : null
    } catch { return null }
  }
  /** A real unload (refresh, close, hard navigation) drops the ticket; a bfcache hide keeps it. Returns the unsubscribe function. */
  const clearOnUnload = (target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): (() => void) => {
    const onPageHide = (event: Event) => { if (!(event as PageTransitionEvent).persisted) clear() }
    target.addEventListener('pagehide', onPageHide)
    return () => target.removeEventListener('pagehide', onPageHide)
  }
  return { clear, remember, read, clearOnUnload }
}

const findBusiness = createTripMemory('landly_find_business')
export const clearFindBusiness = findBusiness.clear
export const rememberFindBusiness = findBusiness.remember
export const readFindBusiness = findBusiness.read
export const clearFindBusinessOnUnload = findBusiness.clearOnUnload

export { MODAL_TTL_MS }
