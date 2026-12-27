'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clearFiltersOnUnload, clearModal, isModalTrip, readFilters, readModal, rememberModal, writeFilters } from '@/lib/offers/raayonitFilterMemory'
import type { OfferDocument } from '@/lib/firebase/offers'
import { useLang } from '@/lib/i18n/useLang'
import { chainsByCategory, keepRaayonitFilters, sameRaayonitCategories } from '@/lib/offers/discoverTab'
import { raayonitCategoryName, type RaayonitCategoryId } from '@/lib/offers/raayonitCategories'
import { chainsInLandlyCategory, landlyCategoryForIds, parseLandlyScope, parseRaayonitScope } from '@/lib/offers/landlyRaayonitCategories'
import { CATEGORY_TILES } from '@/lib/categories'
import { normalizeQuery } from '@/lib/perks/perksFilter'
import { chainMatchesSearch, matchesRedemptionMode, REDEMPTION_MODE_LABEL_KEYS, type RedemptionModeFilter } from '@/lib/offers/raayonitRegions'
import { matchesLocation, nearestBranchLabel, sortByLocation } from '@/lib/perks/locationFilter'
import { useBlurOnDrag, useSearchFocusScroll } from '@/lib/useSearchFocusScroll'
import { usePerksSearch } from '@/lib/perks/PerksSearchProvider'
import LocationFilterBar, { areaName } from '@/components/discover/LocationFilterBar'
import LocationSheet from '@/components/discover/LocationSheet'
import { MemberColumn } from '@/components/layout/MemberPageShell'
import { raayonitRows, RAAYONIT_MORE_ROW } from '@/lib/offers/raayonitRows'
import ChainTile from './ChainTile'
import { cardFooterWidth } from '@/lib/offers/cardFooter'
import RaayonitCategoryRail from './RaayonitCategoryRail'
import RaayonitCategoryDialog from './RaayonitCategoryDialog'
import RaayonitSearchField from './RaayonitSearchField'
import RaayonitFilterMenu, { KASHRUT_FILTER_LABEL_KEYS, kashrutSubjects, NO_RAAYONIT_FILTERS, raayonitFilterCount, type RaayonitFilterValues } from './RaayonitFilterMenu'
import FilterChips, { type FilterChip } from './FilterChips'
import { isKashrutFilter, matchesKashrut, type KashrutFilter, kashrutOffered, kashrutScopes } from '@/lib/offers/kosher'

// "Where to redeem" (native: landly-mobile/src/components/RaayonitTab.tsx): a title, one search field with a Filter button beside it (Category and
// Region live in the button's popover / bottom sheet), a wrapping strip of removable chips (every filter in full; the typed text is cleared by the field's own X) with "Clear all", the live result count and a grid
// of framed venue cards. Tapping a card opens its page (/offers/[offerId]). `initialCategory` (?category=) pre-selects a category; `initialQuery` (?q=) fills the search.
// On touch devices focusing the search scrolls it to just under the header, so results show above the keyboard.
export default memo(function RaayonitTab({ offers: allOffers, initialCategory, initialLandly, initialQuery }: { offers: OfferDocument[]; initialCategory?: string; initialLandly?: string; initialQuery?: string }) {
  const { t, lang } = useLang()
  // A `?category=` link wins; otherwise the filters the member left with (opening a business and pressing back) come back.
  // `?category=` is one Raayonit category or several (a GoLandly category's businesses, comma-separated): several narrow the list as one scope, cleared with the filters.
  // `?landly=` is one GoLandly category, answered by each business's own category (Fashion lists fashion stores, Spa lists spas), not by a set of Raayonit sections.
  const [landly, setLandly] = useState<string | null>(() => parseLandlyScope(initialLandly))
  const offers = useMemo(() => (landly ? chainsInLandlyCategory(allOffers, landly) : allOffers), [allOffers, landly])
  const initialIds = useMemo(() => parseRaayonitScope(initialCategory), [initialCategory])
  const [scope, setScope] = useState<RaayonitCategoryId[] | null>(initialIds.length > 1 ? initialIds : null)
  const [filters, setFilters] = useState<RaayonitFilterValues>(() => {
    if (initialIds.length > 0) return { ...NO_RAAYONIT_FILTERS, categories: initialIds.length === 1 ? [initialIds[0]] : [] }
    const kept = readFilters()
    return kept ? { categories: kept.categories as RaayonitCategoryId[], mode: (['all', 'in_store', 'online'].includes(kept.mode ?? '') ? kept.mode : 'all') as RedemptionModeFilter, kashrut: isKashrutFilter(kept.kashrut) ? kept.kashrut : 'all' } : NO_RAAYONIT_FILTERS
  })
  useEffect(() => { writeFilters(filters) }, [filters])
  useEffect(() => clearFiltersOnUnload(), [])
  // Where: the one location filter Home, Perks and the categories share (Near me with a 5 / 15 / 25 km radius, a region or a city), chosen in the
  // shared LocationSheet and committed once by its Apply. Only the category, the Redemption mode and Kashrut (the Filter) are this hub's own.
  const { filter: loc, setOrigin, setAreaPick, setRadiusKm } = usePerksSearch()
  const clearLocation = () => { setOrigin(null); setAreaPick(null) }
  // Changing the category replaces a deep-link scope (?category= / ?landly=); a place or a search never does.
  const [query, setQuery] = useState(initialQuery ?? '')
  const q = normalizeQuery(query)
  const anchorRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const search = useSearchFocusScroll({ anchorRef, query })
  useBlurOnDrag(inputRef)
  const allGroups = useMemo(() => chainsByCategory(offers, lang, { membership: true }), [offers, lang])
  // Kashrut is offered only where a kosher venue is (food, not hotels or spas): a pick of a category without one resets it to "All".
  const kosherScopes = useMemo(() => kashrutScopes(allGroups), [allGroups])
  const applyFilters = (next: RaayonitFilterValues) => {
    if (!sameRaayonitCategories(next.categories, filters.categories)) { setScope(null); setLandly(null) }
    setFilters(kashrutOffered(kosherScopes, kashrutSubjects(next.categories)) ? next : { ...next, kashrut: 'all' })
  }
  // The picked categories (OR between them, AND with everything else); one the data no longer has drops out.
  const categories = useMemo(() => keepRaayonitFilters(filters.categories, allGroups), [filters.categories, allGroups])
  const mode = filters.mode
  // A deep-link scope (?category= with several, or ?landly=) answers for its own categories; a list with no kosher venue (a remembered pick
  // included) never applies Kashrut.
  const kashrut: KashrutFilter = kashrutOffered(kosherScopes, scope ?? kashrutSubjects(categories)) ? filters.kashrut : 'all'
  // Kashrut changed inside a "Show all" list is the hub's own filter, so the hub's rows and count follow it.
  const setKashrut = useCallback((k: KashrutFilter) => setFilters((f) => ({ ...f, kashrut: k })), [])
  // Back from a business opened inside a "Show all" list reopens that list, search included; a `?category=` / `?q=` entry never does.
  const [returning, setReturning] = useState(() => (initialIds.length > 0 || initialQuery ? null : readModal()))
  const [openId, setOpenId] = useState<string | null>(returning?.showAllCategoryId ?? null)
  // Leaving for another top-level route forgets the list; going to a business page (or a remount on the way back) keeps it.
  useEffect(() => () => { if (!isModalTrip(window.location.pathname)) clearModal() }, [])
  const { visible, groups, anyKashrutGroups } = useMemo(() => {
    // A place (radius or area) answers by each venue's branches, nearest branch first; the Filter's Redemption mode and Kashrut narrow it further.
    const byPlace = loc ? sortByLocation(offers.filter((o) => matchesLocation(o, loc)), loc) : offers
    const byRegion = mode === 'all' ? byPlace : byPlace.filter((o) => matchesRedemptionMode(o, mode))
    const bySearch = q ? byRegion.filter((o) => chainMatchesSearch(o, q, t, lang)) : byRegion
    const pick = (list: OfferDocument[]) => {
      const grouped = chainsByCategory(list, lang, { membership: true })
      return scope ? grouped.filter((g) => scope.includes(g.id)) : categories.length === 0 ? grouped : grouped.filter((g) => categories.includes(g.id))
    }
    const byKashrut = kashrut === 'all' ? bySearch : bySearch.filter((o) => matchesKashrut(o, kashrut))
    const picked = pick(byKashrut)
    // A place lists the venues themselves, nearest first, not the category groups' alphabetical order.
    return {
      visible: loc ? byKashrut.filter((o) => picked.some((g) => g.offers.includes(o))) : [...new Map(picked.flatMap((g) => g.offers).map((o) => [o.id, o] as const)).values()],
      groups: picked,
      // The rows without Kashrut: an open "Show all" list whose category has no match under a stricter pick stays open on its empty state.
      anyKashrutGroups: kashrut === 'all' ? picked : pick(bySearch),
    }
  }, [offers, mode, kashrut, loc, q, categories, scope, t, lang])
  // Browsing (no search, no category) is one row per category; a search or a picked category lists the matches as a grid.
  const rows = !q && categories.length === 0 && !loc && !scope && !landly
  const rowList = useMemo(() => raayonitRows(groups), [groups])
  const rowTitle = (id: string) => (id === RAAYONIT_MORE_ROW ? t('raayonit_row_more') : raayonitCategoryName(id as RaayonitCategoryId, lang))
  const anyKashrutRows = useMemo(() => raayonitRows(anyKashrutGroups), [anyKashrutGroups])
  const openRow = openId ? rowList.find((r) => r.id === openId) ?? anyKashrutRows.find((r) => r.id === openId) : undefined
  const active: RaayonitFilterValues = { categories, mode, kashrut }
  const count = raayonitFilterCount(active) + (loc ? 1 : 0) + (scope || landly ? 1 : 0)
  // Each card's nearest-branch line, worked out once per list or place (the labels are cached, so a card keeps its props and is not re-rendered).
  const places = useMemo(() => (loc ? new Map(visible.map((o) => [o.id, nearestBranchLabel(o, loc, lang)] as const)) : null), [visible, loc, lang])
  const footerWidth = cardFooterWidth(visible, lang)
  const scopeTile = scope ? CATEGORY_TILES.find((tile) => tile.category === landlyCategoryForIds(scope)) : undefined
  const landlyTile = landly ? CATEGORY_TILES.find((tile) => tile.category === landly) : undefined
  const scopeLabel = landly ? (landlyTile ? t(landlyTile.labelKey) : landly) : scope ? (scopeTile ? t(scopeTile.labelKey) : scope.map((id) => raayonitCategoryName(id, lang)).join(', ')) : null
  const typed = query.trim()
  // Every filter on, each in full as its own removable chip (a wrapping strip, never one truncated line). A place shows once: a region or city as a
  // chip here, Near me as the radius bar above.
  const chips: FilterChip[] = [
    scopeLabel ? { key: 'scope', label: scopeLabel, onRemove: () => { setScope(null); setLandly(null) } } : null,
    ...categories.map((id) => ({ key: `c:${id}`, label: raayonitCategoryName(id, lang), onRemove: () => setFilters((f) => ({ ...f, categories: f.categories.filter((c) => c !== id) })) })),
    loc?.kind === 'area' ? { key: 'loc', label: areaName(loc, lang), onRemove: clearLocation } : null,
    mode !== 'all' ? { key: 'mode', label: t(REDEMPTION_MODE_LABEL_KEYS[mode]), onRemove: () => setFilters((f) => ({ ...f, mode: 'all' })) } : null,
    kashrut !== 'all' ? { key: 'kashrut', label: t(KASHRUT_FILTER_LABEL_KEYS[kashrut]), onRemove: () => setFilters((f) => ({ ...f, kashrut: 'all' })) } : null,
  ].filter((c): c is FilterChip => c !== null)
  // The filters only: the typed text stays, cleared by the X in the field.
  const clearAll = () => { clearLocation(); setScope(null); setLandly(null); setFilters(NO_RAAYONIT_FILTERS) }
  const emptyButton = 'min-h-11 rounded-full border border-brand/30 bg-white px-5 text-sm font-bold text-brand transition-colors [@media(hover:hover)]:hover:bg-brandTint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'
  const list = visible.length === 0 ? (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-sm text-muted">{typed && count > 0 ? t('raayonit_no_results_filtered').replace('{query}', typed) : t('raayonit_no_results')}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {typed && count > 0 && <button type="button" onClick={() => applyFilters(NO_RAAYONIT_FILTERS)} className={emptyButton}>{t('raayonit_search_all_categories')}</button>}
        {typed && <button type="button" onClick={() => setQuery('')} className={emptyButton}>{t('raayonit_clear_search')}</button>}
        {!typed && count > 0 && <button type="button" onClick={() => applyFilters(NO_RAAYONIT_FILTERS)} className={emptyButton}>{t('raayonit_filter_clear')}</button>}
      </div>
    </div>
  ) : rows ? null : (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">{visible.map((o) => <li key={o.id}><ChainTile offer={o} footerWidth={footerWidth} place={places?.get(o.id) ?? null} placeSlot={!!places} /></li>)}</ul>
  )
  return (
    <div className={search.reserve ? 'min-h-dvh' : undefined}>
      <MemberColumn wide>
      <section aria-labelledby="businesses-title" className="mx-auto w-full max-w-6xl">
        <h2 id="businesses-title" className="text-[22px] font-extrabold tracking-tight text-ink sm:text-2xl">{t('raayonit_where_title')}</h2>
        <div ref={anchorRef} className="mt-3.5 flex scroll-mt-[calc(var(--header-offset)+8px)] items-center gap-2">
          <RaayonitSearchField className="flex-1" value={query} onChange={setQuery} inputRef={inputRef} onFocus={search.onFocus} onBlur={search.onBlur} />
          {/* iOS Safari keeps the keyboard up when a button is tapped: close it before a panel opens. */}
          <div className="contents" onClickCapture={() => inputRef.current?.blur()}>
            <RaayonitFilterMenu values={active} onApply={applyFilters} categories={allGroups.map((g) => ({ id: g.id, label: raayonitCategoryName(g.id, lang) }))} kashrutScopes={kosherScopes} />
            <LocationSheet />
          </div>
        </div>
        <LocationFilterBar className="mt-3" filter={loc?.kind === 'gps' ? loc : null} onRadius={setRadiusKm} onClear={clearLocation} />
        {chips.length > 0 && (
          <FilterChips className="mt-3" chips={chips} onClearAll={clearAll} />
        )}
        <p role="status" className="mt-4 text-sm font-bold text-ink">{t('raayonit_results').split('{count}').map((part, i, all) => <span key={i}>{part}{i < all.length - 1 && <bdi dir="ltr">{visible.length}</bdi>}</span>)}</p>
        {list}
      </section>
      </MemberColumn>
      {rows && visible.length > 0 && (
        <div className="mt-4">
          {rowList.map((row, i) => (
            <RaayonitCategoryRail divider={i > 0} key={row.id} id={`raayonit-row-${row.id}`} title={rowTitle(row.id)} offers={row.offers} hasMore={row.hasMore} onShowAll={() => { rememberModal({ showAllCategoryId: row.id, showAllSearch: '' }); setReturning(null); setOpenId(row.id) }} />
          ))}
        </div>
      )}
      {openRow && <RaayonitCategoryDialog title={rowTitle(openRow.id)} offers={openRow.all} kashrut={kashrut} onKashrutChange={setKashrut} initialQuery={returning?.showAllCategoryId === openRow.id ? returning.showAllSearch : ''} initialSub={returning?.showAllCategoryId === openRow.id ? returning.showAllSub : 'all'} onLeave={(search, sub) => rememberModal({ showAllCategoryId: openRow.id, showAllSearch: search, showAllSub: sub })} onClose={() => { clearModal(); setReturning(null); setOpenId(null) }} />}
    </div>
  )
})
