import { memo, useCallback, useMemo, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { peekModalTicket, rememberModalTicket } from '../lib/raayonitModalMemory'
import { Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native'
import type { OfferDocument } from '@shared/firebase/offers'
import { chainsByCategory, keepRaayonitFilters, sameRaayonitCategories } from '@shared/offers/discoverTab'
import { raayonitCategoryName, type RaayonitCategoryId } from '@shared/offers/raayonitCategories'
import { chainsInLandlyCategory, landlyCategoryForIds, parseLandlyScope, parseRaayonitScope } from '@shared/offers/landlyRaayonitCategories'
import { CATEGORY_TILES } from '@shared/categories'
import { normalizeQuery } from '@shared/perks/perksFilter'
import { chainMatchesSearch, matchesRedemptionMode, REDEMPTION_MODE_LABEL_KEYS } from '@shared/offers/raayonitRegions'
import { matchesLocation, nearestBranchLabel, sortByLocation } from '@shared/perks/locationFilter'
import { raayonitRows, RAAYONIT_MORE_ROW } from '@shared/offers/raayonitRows'
import { isolateLtr } from '@shared/home/superShowcase'
import AppText from './AppText'
import ChainTile from './ChainTile'
import { cardFooterWidth } from '@shared/offers/cardFooter'
import LineIcon from './LineIcon'
import LocationFilterBar, { areaName } from './LocationFilterBar'
import RaayonitCategoryRail from './RaayonitCategoryRail'
import RaayonitCategorySheet from './RaayonitCategorySheet'
import RaayonitFilterSheet, { KASHRUT_FILTER_LABEL_KEYS, kashrutSubjects, NO_RAAYONIT_FILTERS, raayonitFilterCount, type RaayonitFilterValues } from './RaayonitFilterSheet'
import FilterChips, { type FilterChip } from './FilterChips'
import { kashrutOffered, kashrutScopes, matchesKashrut, type KashrutFilter } from '@shared/offers/kosher'
import { useLang } from '../i18n/LangProvider'
import { useLocationFilter } from '../lib/useLocationFilter'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// "Where to redeem" (web: components/raayonit/RaayonitTab.tsx): a title, one search field with a Filter button beside it (Category and Region
// live in the button's bottom sheet, RaayonitFilterSheet.tsx), a wrapping strip of removable chips (every filter in full) with "Clear all", the live result
// count and a grid of framed venue cards. Tapping a card opens its page. `initialCategory` (?category=) pre-selects a category; `initialQuery` (?q=) fills the search.
export default memo(function RaayonitTab({ offers: allOffers, initialCategory, initialLandly, initialQuery }: { offers: OfferDocument[]; initialCategory?: string; initialLandly?: string; initialQuery?: string }) {
  const { t, lang, isRtl } = useLang()
  // `?category=` is one Raayonit category or several (a GoLandly category's businesses, comma-separated): several narrow the list as one scope, cleared with the filters.
  // `?landly=` is one GoLandly category, answered by each business's own category (Fashion lists fashion stores, Spa lists spas), not by a set of Raayonit sections.
  const [landly, setLandly] = useState<string | null>(() => parseLandlyScope(initialLandly))
  const offers = useMemo(() => (landly ? chainsInLandlyCategory(allOffers, landly) : allOffers), [allOffers, landly])
  const initialIds = useMemo(() => parseRaayonitScope(initialCategory), [initialCategory])
  const [scope, setScope] = useState<RaayonitCategoryId[] | null>(initialIds.length > 1 ? initialIds : null)
  const [filters, setFilters] = useState<RaayonitFilterValues>({ ...NO_RAAYONIT_FILTERS, categories: initialIds.length === 1 ? [initialIds[0]] : [] })
  // Where: the one location filter Home, Perks and the categories share (Near me with a 5 / 15 / 25 km radius, a region or a city), chosen in the
  // shared LocationSheet and committed once by its Apply. Only the category, the Redemption mode and Kashrut (the Filter) are this hub's own.
  const location = useLocationFilter()
  const loc = location.filter
  // Changing the category replaces a deep-link scope (?category= / ?landly=); a place or a search never does.
  const [query, setQuery] = useState(initialQuery ?? '')
  const q = normalizeQuery(query)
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
  // A deep-link scope (?category= with several, or ?landly=) answers for its own categories; a list with no kosher venue never applies Kashrut.
  const kashrut: KashrutFilter = kashrutOffered(kosherScopes, scope ?? kashrutSubjects(categories)) ? filters.kashrut : 'all'
  // Kashrut changed inside a "Show all" sheet is the hub's own filter, so the hub's rows and count follow it.
  const setKashrut = useCallback((k: KashrutFilter) => setFilters((f) => ({ ...f, kashrut: k })), [])
  const [openId, setOpenId] = useState<string | null>(null)
  // Back from a business opened inside a "Show all" sheet reopens that sheet, search included. A `?category=` / `?q=` entry never restores one.
  const [restored, setRestored] = useState<{ id: string; search: string; sub: string } | null>(null)
  const fresh = initialIds.length > 0 || !!initialQuery
  useFocusEffect(useCallback(() => {
    if (fresh) return
    const ticket = peekModalTicket()
    if (ticket) { setRestored({ id: ticket.showAllCategoryId, search: ticket.showAllSearch, sub: ticket.showAllSub }); setOpenId(ticket.showAllCategoryId) }
  }, [fresh]))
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
      // The rows without Kashrut: an open "Show all" sheet whose category has no match under a stricter pick stays open on its empty state.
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
  const clearAll = () => { location.clear(); setScope(null); setLandly(null); setFilters(NO_RAAYONIT_FILTERS); setQuery('') }
  // Every filter on, each in full as its own removable chip (a wrapping strip, never one truncated line).
  const chips: FilterChip[] = [
    typed ? { key: 'q', label: `“${typed}”`, onRemove: () => setQuery('') } : null,
    scopeLabel ? { key: 'scope', label: scopeLabel, onRemove: () => { setScope(null); setLandly(null) } } : null,
    ...categories.map((id) => ({ key: `c:${id}`, label: raayonitCategoryName(id, lang), onRemove: () => setFilters((f) => ({ ...f, categories: f.categories.filter((c) => c !== id) })) })),
    loc ? { key: 'loc', label: loc.kind === 'gps' ? `${t('geo_near_me_btn')} · ${loc.radiusKm} ${lang === 'he' ? 'ק״מ' : lang === 'ru' ? 'км' : 'km'}` : areaName(loc, lang), onRemove: location.clear } : null,
    mode !== 'all' ? { key: 'mode', label: t(REDEMPTION_MODE_LABEL_KEYS[mode]), onRemove: () => setFilters((f) => ({ ...f, mode: 'all' })) } : null,
    kashrut !== 'all' ? { key: 'kashrut', label: t(KASHRUT_FILTER_LABEL_KEYS[kashrut]), onRemove: () => setFilters((f) => ({ ...f, kashrut: 'all' })) } : null,
  ].filter((c): c is FilterChip => c !== null)
  const { width } = useWindowDimensions()
  const cellPct = width >= 1280 ? '18.6%' : width >= 900 ? '23.8%' : '48%'
  return (
    <View>
      <AppText accessibilityRole="header" style={styles.title}>{t('raayonit_where_title')}</AppText>
      <View style={styles.toolbar}>
        <View style={styles.search}>
          <LineIcon name="search" size={16} color={colors.textFaint} strokeWidth={2} />
          <TextInput value={query} onChangeText={setQuery} placeholder={t('raayonit_search_business')} placeholderTextColor={colors.textFaint} style={[styles.input, { textAlign: isRtl ? 'right' : 'left' }]} accessibilityLabel={t('raayonit_search_business')} returnKeyType="search" />
        </View>
      </View>
      <View style={styles.buttons}>
        <View style={styles.buttonSlot}>
          <RaayonitFilterSheet
            values={active}
            onApply={applyFilters}
            categories={allGroups.map((g) => ({ id: g.id, label: raayonitCategoryName(g.id, lang) }))}
            kashrutScopes={kosherScopes}
          />
        </View>
        <View style={styles.buttonSlot}>
          <RaayonitFilterSheet mode="region" values={active} onApply={applyFilters} categories={[]} location={loc} onLocationApply={location.apply} />
        </View>
      </View>
      <LocationFilterBar filter={loc} onRadius={location.setRadiusKm} onClear={location.clear} />
      {/* `typed` is a string: coerced, so an empty search never puts a bare "" inside this View. */}
      {(count > 0 || !!typed) && (
        <FilterChips chips={chips} onClearAll={clearAll} style={styles.summary} />
      )}
      <AppText accessibilityLiveRegion="polite" style={styles.results}>{t('raayonit_results').replace('{count}', isolateLtr(String(visible.length)))}</AppText>
      {visible.length === 0 ? (
        <View style={styles.emptyBox}>
          <AppText style={styles.empty}>{typed && count > 0 ? t('raayonit_no_results_filtered').replace('{query}', typed) : t('raayonit_no_results')}</AppText>
          <View style={styles.emptyActions}>
            {typed && count > 0 && <EmptyAction label={t('raayonit_search_all_categories')} onPress={() => applyFilters(NO_RAAYONIT_FILTERS)} />}
            {typed ? <EmptyAction label={t('raayonit_clear_search')} onPress={() => setQuery('')} /> : count > 0 ? <EmptyAction label={t('raayonit_filter_clear')} onPress={() => applyFilters(NO_RAAYONIT_FILTERS)} /> : null}
          </View>
        </View>
      ) : rows ? (
        rowList.map((row, i) => <RaayonitCategoryRail key={row.id} divider={i > 0} title={rowTitle(row.id)} offers={row.offers} hasMore={row.hasMore} onShowAll={() => { rememberModalTicket(row.id, ''); setRestored(null); setOpenId(row.id) }} />)
      ) : (
        <View style={styles.grid}>{visible.map((o) => <View key={o.id} style={{ width: cellPct }}><ChainTile offer={o} footerWidth={footerWidth} place={places?.get(o.id) ?? null} placeSlot={!!places} /></View>)}</View>
      )}
      {openRow && <RaayonitCategorySheet id={openRow.id} initialQuery={restored?.id === openRow.id ? restored.search : ''} initialSub={restored?.id === openRow.id ? restored.sub : 'all'} title={rowTitle(openRow.id)} offers={openRow.all} kashrut={kashrut} onKashrutChange={setKashrut} onClose={() => { setRestored(null); setOpenId(null) }} />}
    </View>
  )
})

function EmptyAction({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.emptyAction, pressed && { opacity: 0.75 }]}>
      <AppText style={styles.emptyActionText}>{label}</AppText>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  title: { marginTop: 28, fontSize: 22, fontWeight: '800', letterSpacing: -0.5, color: colors.heading },
  // The search takes the full width, so its placeholder reads whole; Filter and Location share the row below, equal in width.
  toolbar: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 8 },
  buttonSlot: { flex: 1, minWidth: 0 },
  search: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  input: { flex: 1, fontSize: 15, color: colors.textStrong, paddingVertical: 0, ...webOnly({ outlineStyle: 'none' }) },
  summary: { marginTop: 12 },
  results: { marginTop: 16, fontSize: 14, fontWeight: '700', color: colors.heading },
  emptyBox: { alignItems: 'center', gap: 14, paddingVertical: 28 },
  empty: { fontSize: 14, color: colors.textMuted, textAlign: 'center' },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  emptyAction: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#C7D2FE', backgroundColor: colors.white, ...webOnly({ cursor: 'pointer' }) },
  emptyActionText: { fontSize: 14, fontWeight: '700', color: colors.brand },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 },
})
