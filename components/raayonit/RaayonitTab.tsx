'use client'

import { memo, useEffect, useMemo, useState } from 'react'
import { clearFiltersOnUnload, clearModal, isModalTrip, readFilters, readModal, rememberModal, writeFilters } from '@/lib/offers/raayonitFilterMemory'
import { Search } from 'lucide-react'
import type { OfferDocument } from '@/lib/firebase/offers'
import { useLang } from '@/lib/i18n/useLang'
import { chainsByCategory, keepRaayonitFilter } from '@/lib/offers/discoverTab'
import { raayonitCategoryName, type RaayonitCategoryId } from '@/lib/offers/raayonitCategories'
import { chainsInLandlyCategory, landlyCategoryForIds, parseLandlyScope, parseRaayonitScope } from '@/lib/offers/landlyRaayonitCategories'
import { CATEGORY_TILES } from '@/lib/categories'
import { normalizeQuery } from '@/lib/perks/perksFilter'
import { chainMatchesSearch, matchesRedemptionMode, REDEMPTION_MODE_LABEL_KEYS, type RedemptionModeFilter } from '@/lib/offers/raayonitRegions'
import { matchesLocation, nearestBranchLabel, sortByLocation } from '@/lib/perks/locationFilter'
import { usePerksSearch } from '@/lib/perks/PerksSearchProvider'
import LocationFilterBar, { areaName } from '@/components/discover/LocationFilterBar'
import LocationSheet from '@/components/discover/LocationSheet'
import { MemberColumn } from '@/components/layout/MemberPageShell'
import { raayonitRows, RAAYONIT_MORE_ROW } from '@/lib/offers/raayonitRows'
import ChainTile from './ChainTile'
import RaayonitCategoryRail from './RaayonitCategoryRail'
import RaayonitCategoryDialog from './RaayonitCategoryDialog'
import RaayonitFilterMenu, { NO_RAAYONIT_FILTERS, raayonitFilterCount, type RaayonitFilterValues } from './RaayonitFilterMenu'

// "Where to redeem" (native: landly-mobile/src/components/RaayonitTab.tsx): a title, one search field with a Filter button beside it (Category and
// Region live in the button's popover / bottom sheet), a summary bar with "Clear filters" while any filter is on, the live result count and a grid
// of framed venue cards. Tapping a card opens its page (/offers/[offerId]). `initialCategory` (?category=) pre-selects a category; `initialQuery` (?q=) fills the search.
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
    if (initialIds.length > 0) return { ...NO_RAAYONIT_FILTERS, category: initialIds.length === 1 ? initialIds[0] : 'all' }
    const kept = readFilters()
    return kept ? { category: kept.category as RaayonitCategoryId, mode: (['all', 'in_store', 'online'].includes(kept.mode ?? '') ? kept.mode : 'all') as RedemptionModeFilter } : NO_RAAYONIT_FILTERS
  })
  useEffect(() => { writeFilters(filters) }, [filters])
  useEffect(() => clearFiltersOnUnload(), [])
  // Where: the one location filter Home, Perks and the categories share (Near me with a 5 / 15 / 25 km radius, a region or a city), chosen in the
  // shared LocationSheet and committed once by its Apply. Only the category and the Redemption mode (the Filter) are this hub's own.
  const { filter: loc, setOrigin, setAreaPick, setRadiusKm } = usePerksSearch()
  const clearLocation = () => { setOrigin(null); setAreaPick(null) }
  // Changing the category replaces a deep-link scope (?category= / ?landly=); a place or a search never does.
  const applyFilters = (next: RaayonitFilterValues) => {
    if (next.category !== filters.category) { setScope(null); setLandly(null) }
    setFilters(next)
  }
  const [query, setQuery] = useState(initialQuery ?? '')
  const q = normalizeQuery(query)
  const allGroups = useMemo(() => chainsByCategory(offers, lang, { membership: true }), [offers, lang])
  const category = keepRaayonitFilter(filters.category, allGroups)
  const mode = filters.mode
  // Back from a business opened inside a "Show all" list reopens that list, search included; a `?category=` / `?q=` entry never does.
  const [returning, setReturning] = useState(() => (initialIds.length > 0 || initialQuery ? null : readModal()))
  const [openId, setOpenId] = useState<string | null>(returning?.showAllCategoryId ?? null)
  // Leaving for another top-level route forgets the list; going to a business page (or a remount on the way back) keeps it.
  useEffect(() => () => { if (!isModalTrip(window.location.pathname)) clearModal() }, [])
  const { visible, groups } = useMemo(() => {
    // A place (radius or area) answers by each venue's branches, nearest branch first; the Filter's Redemption mode narrows it further.
    const byPlace = loc ? sortByLocation(offers.filter((o) => matchesLocation(o, loc)), loc) : offers
    const byRegion = mode === 'all' ? byPlace : byPlace.filter((o) => matchesRedemptionMode(o, mode))
    const bySearch = q ? byRegion.filter((o) => chainMatchesSearch(o, q, t, lang)) : byRegion
    const grouped = chainsByCategory(bySearch, lang, { membership: true })
    const picked = scope ? grouped.filter((g) => scope.includes(g.id)) : category === 'all' ? grouped : grouped.filter((g) => g.id === category)
    // A place lists the venues themselves, nearest first, not the category groups' alphabetical order.
    return { visible: loc ? bySearch.filter((o) => picked.some((g) => g.offers.includes(o))) : [...new Map(picked.flatMap((g) => g.offers).map((o) => [o.id, o] as const)).values()], groups: picked }
  }, [offers, mode, loc, q, category, scope, t, lang])
  // Browsing (no search, no category) is one row per category; a search or a picked category lists the matches as a grid.
  const rows = !q && category === 'all' && !loc && !scope && !landly
  const rowList = useMemo(() => raayonitRows(groups), [groups])
  const rowTitle = (id: string) => (id === RAAYONIT_MORE_ROW ? t('raayonit_row_more') : raayonitCategoryName(id as RaayonitCategoryId, lang))
  const openRow = openId ? rowList.find((r) => r.id === openId) : undefined
  const active: RaayonitFilterValues = { category, mode }
  const count = raayonitFilterCount(active) + (loc ? 1 : 0) + (scope || landly ? 1 : 0)
  // Each card's nearest-branch line, worked out once per list or place (the labels are cached, so a card keeps its props and is not re-rendered).
  const places = useMemo(() => (loc ? new Map(visible.map((o) => [o.id, nearestBranchLabel(o, loc, lang)] as const)) : null), [visible, loc, lang])
  const scopeTile = scope ? CATEGORY_TILES.find((tile) => tile.category === landlyCategoryForIds(scope)) : undefined
  const landlyTile = landly ? CATEGORY_TILES.find((tile) => tile.category === landly) : undefined
  const scopeLabel = landly ? (landlyTile ? t(landlyTile.labelKey) : landly) : scope ? (scopeTile ? t(scopeTile.labelKey) : scope.map((id) => raayonitCategoryName(id, lang)).join(', ')) : null
  const typed = query.trim()
  const summary = [typed ? `“${typed}”` : null, scopeLabel, category !== 'all' ? raayonitCategoryName(category, lang) : null, loc?.kind === 'gps' ? `${t('geo_near_me_btn')} · ${loc.radiusKm} ${lang === 'he' ? 'ק״מ' : lang === 'ru' ? 'км' : 'km'}` : loc ? areaName(loc, lang) : null, mode !== 'all' ? t(REDEMPTION_MODE_LABEL_KEYS[mode]) : null].filter(Boolean).join(' · ')
  const clearAll = () => { clearLocation(); setScope(null); setLandly(null); setFilters(NO_RAAYONIT_FILTERS); setQuery('') }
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
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">{visible.map((o) => <li key={o.id}><ChainTile offer={o} place={places?.get(o.id) ?? null} /></li>)}</ul>
  )
  return (
    <div>
      <MemberColumn wide>
      <section aria-labelledby="businesses-title" className="mx-auto w-full max-w-6xl">
        <h2 id="businesses-title" className="text-[22px] font-extrabold tracking-tight text-ink sm:text-2xl">{t('raayonit_where_title')}</h2>
        <div className="mt-3.5 flex items-center gap-2">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[14px] bg-slate-100 px-3.5 focus-within:ring-2 focus-within:ring-brand/40">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('raayonit_search_business')} aria-label={t('raayonit_search_business')} className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-slate-400" />
          </label>
          <RaayonitFilterMenu values={active} onApply={applyFilters} categories={allGroups.map((g) => ({ id: g.id, label: raayonitCategoryName(g.id, lang) }))} />
          <LocationSheet />
        </div>
        <LocationFilterBar className="mt-3" filter={loc} onRadius={setRadiusKm} onClear={clearLocation} />
        {(count > 0 || typed) && (
          <div className="mt-3 flex min-h-10 items-center gap-3 rounded-xl bg-brandTint px-3">
            <bdi dir="auto" className="min-w-0 flex-1 truncate text-[13px] font-semibold text-brand">{summary}</bdi>
            <button type="button" onClick={clearAll} className="min-h-10 shrink-0 text-[13px] font-bold text-brand underline">{t('raayonit_filter_clear_all')}</button>
          </div>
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
      {openRow && <RaayonitCategoryDialog title={rowTitle(openRow.id)} offers={openRow.all} initialQuery={returning?.showAllCategoryId === openRow.id ? returning.showAllSearch : ''} initialSub={returning?.showAllCategoryId === openRow.id ? returning.showAllSub : 'all'} onLeave={(search, sub) => rememberModal({ showAllCategoryId: openRow.id, showAllSearch: search, showAllSub: sub })} onClose={() => { clearModal(); setReturning(null); setOpenId(null) }} />}
    </div>
  )
})
