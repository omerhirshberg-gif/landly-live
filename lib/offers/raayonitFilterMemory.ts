
/** The hub's filters survive opening a business and coming back (the page remounts): kept for the tab session only, nothing leaves the device. */
const KEY = 'landly_raayonit_filters'
/** The hub's own filters (category, Nationwide / Online). Never the location: that lives in PerksSearchProvider only, so a restored page can't overwrite or revert a place the member just applied (and coordinates are never written to storage). */
export interface RememberedFilters { /** The picked categories, any of which a venue may be in; [] is every category. */ categories: string[]; /** Redemption mode ('all' | 'in_store' | 'online'). */ mode?: string; /** Kashrut ('all' | 'kosher' | 'mehadrin'). */ kashrut?: string }

/**
 * The stored categories, in the multi-select form: `categories: [...]`, or a memory written before it (`category: 'cafes-restaurants'`, 'all' for
 * none). Null when neither is there.
 */
export function rememberedCategories(raw: { categories?: unknown; category?: unknown } | null | undefined): string[] | null {
  if (!raw) return null
  if (Array.isArray(raw.categories)) return [...new Set(raw.categories.filter((c): c is string => typeof c === 'string' && c !== '' && c !== 'all'))]
  if (typeof raw.category === 'string') return raw.category && raw.category !== 'all' ? [raw.category] : []
  return null
}

export function clearFilters(): void {
  try { sessionStorage.removeItem(KEY) } catch { /* nothing to clear */ }
  clearModal()
}

/**
 * The open "Show all" category list, kept only for the trip into one of its businesses and back (opening a business leaves the hub, and Back remounts it):
 * the category's row id and what was typed in the list's own search. A ticket, not a preference: written when the list opens and again when the member taps a business in it,
 * read by every mount of the hub, dropped by closing the list, by a refresh or unload, by leaving /raayonit and /offers for another route, by a fresh entry (`?category=` / `?q=`), and after MODAL_TTL_MS.
 * Native keeps the same ticket in memory (landly-mobile/src/lib/raayonitModalMemory.ts).
 */
const MODAL_KEY = 'landly_raayonit_modal'
export const MODAL_TTL_MS = 15 * 60 * 1000
export interface RememberedModal { showAllCategoryId: string; showAllSearch: string; /** The list's own category pill ('all' or a category id). */ showAllSub: string; savedAt: number; /** The page load that wrote the ticket (`performance.timeOrigin`), so a refresh can be told from an in-app Back. */ doc?: number }
export const modalIsFresh = (m: Pick<RememberedModal, 'savedAt'>, now: number): boolean => Number.isFinite(m.savedAt) && now - m.savedAt >= 0 && now - m.savedAt <= MODAL_TTL_MS

/** Whether a path is part of the trip the ticket serves: the hub itself or a business page opened from it. */
export const isModalTrip = (pathname: string): boolean => /^\/(raayonit(\/|$)|offers\/)/.test(pathname)

export function clearModal(): void {
  try { sessionStorage.removeItem(MODAL_KEY) } catch { /* nothing to clear */ }
}

export function rememberModal(m: { showAllCategoryId: string; showAllSearch: string; showAllSub?: string }, now: number = Date.now()): void {
  try { sessionStorage.setItem(MODAL_KEY, JSON.stringify({ showAllCategoryId: m.showAllCategoryId, showAllSearch: m.showAllSearch, showAllSub: m.showAllSub ?? 'all', savedAt: now, doc: pageLoadId() } satisfies RememberedModal)) } catch { /* private mode: the list simply stays closed on return */ }
}

/** The ticket, or null: a refresh, a missing, malformed or stale ticket all read as none (and are dropped). Reading never consumes it: the page can mount more than once on the way back (auth and offers load), and every mount must see it. */
/** Identifies this page load: constant across in-app navigations, new after a refresh or a full load. */
export const pageLoadId = (): number => { try { const o = Math.round(performance.timeOrigin); return Number.isFinite(o) ? o : 0 } catch { return 0 } }

export function readModal(now: number = Date.now()): RememberedModal | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(MODAL_KEY) ?? 'null') as Partial<RememberedModal> | null
    if (!raw || typeof raw.showAllCategoryId !== 'string' || !raw.showAllCategoryId || typeof raw.savedAt !== 'number') { clearModal(); return null }
    const m: RememberedModal = { showAllCategoryId: raw.showAllCategoryId, showAllSearch: typeof raw.showAllSearch === 'string' ? raw.showAllSearch : '', showAllSub: typeof raw.showAllSub === 'string' && raw.showAllSub ? raw.showAllSub : 'all', savedAt: raw.savedAt, doc: typeof raw.doc === 'number' ? raw.doc : undefined }
    if (!modalIsFresh(m, now)) { clearModal(); return null }
    // A page load's navigation type never changes: after one refresh every in-app Back still reads "reload". So a refresh only ends a ticket
    // written by an earlier page load; one written by this very page load (list opened, business tapped, Back) always comes back.
    if (m.doc !== pageLoadId() && isReloadNavigation()) { clearModal(); return null }
    return m
  } catch { return null }
}

/**
 * Whether this page load is a refresh. Navigation Timing level 2 first, the legacy `performance.navigation` (type 1) for older
 * Safari / WebViews. A back / forward load reports `back_forward` (or 2), so it is never mistaken for a refresh.
 */
export function isReloadNavigation(perf: Pick<Performance, 'getEntriesByType'> & { navigation?: { type?: number } } | undefined = typeof performance === 'undefined' ? undefined : performance): boolean {
  try {
    const entry = perf?.getEntriesByType?.('navigation')?.[0] as { type?: string } | undefined
    if (entry?.type) return entry.type === 'reload'
    return perf?.navigation?.type === 1
  } catch { return false }
}

/**
 * A refresh starts clean; Back (including a bfcache restore) keeps what the member chose.
 * `pagehide` with `persisted: false` is a real unload (refresh, close, hard navigation): the memory is dropped so a
 * browser that mis-reports the navigation type still resets. `persisted: true` means the page is going into the bfcache and will come back as it was.
 * Returns the unsubscribe function.
 */
export function clearFiltersOnUnload(target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  const onPageHide = (event: Event) => { if (!(event as PageTransitionEvent).persisted) clearFilters() }
  target.addEventListener('pagehide', onPageHide)
  return () => target.removeEventListener('pagehide', onPageHide)
}

export function readFilters(): RememberedFilters | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as (Partial<RememberedFilters> & { category?: unknown; doc?: number }) | null
    // Only the filters are dropped here: the "Show all" ticket is read right after, and a refresh must not take it with it (see readModal).
    if (raw && raw.doc !== pageLoadId() && isReloadNavigation()) { sessionStorage.removeItem(KEY); return null }
    const categories = rememberedCategories(raw)
    if (!raw || !categories) return null
    return { categories, mode: typeof raw.mode === 'string' ? raw.mode : 'all', ...(typeof raw.kashrut === 'string' ? { kashrut: raw.kashrut } : {}) }
  } catch { return null }
}

export function writeFilters(f: RememberedFilters): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ...f, doc: pageLoadId() })) } catch { /* private mode: the filters just reset on return */ }
}
