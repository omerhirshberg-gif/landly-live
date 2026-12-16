import { useMemo, useState } from 'react'
import { clearModalTicket, rememberModalTicket } from '../lib/raayonitModalMemory'
import {Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native'
import type { OfferDocument } from '@shared/firebase/offers'
import { isolateLtr } from '@shared/home/superShowcase'
import { normalizeQuery } from '@shared/perks/perksFilter'
import { raayonitCategoriesOf, raayonitCategoryOf, raayonitCategoryShortName, type RaayonitCategoryId } from '@shared/offers/raayonitCategories'
import { chainMatchesSearch } from '@shared/offers/raayonitRegions'
import { hasKashrut, KASHRUT_FILTERS, matchesKashrut, type KashrutFilter } from '@shared/offers/kosher'
import { KASHRUT_FILTER_LABEL_KEYS } from './RaayonitFilterSheet'
import { tick } from '../lib/haptics'
import AppText from './AppText'
import ChainTile from './ChainTile'
import { cardFooterWidth } from '@shared/offers/cardFooter'
import LineIcon from './LineIcon'
import SwipeSheet, { SheetScrollView } from './SwipeSheet'
import { useLang } from '../i18n/LangProvider'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// A category's full list (web: components/raayonit/RaayonitCategoryDialog.tsx), opened by its row's "Show all": a bottom sheet with the category
// name and count, a close button, the search, a compact Kashrut control (All / Kosher / Kosher Mehadrin) and the venues in a two-column grid
// (wider windows get more columns). Kashrut is the hub's own filter when the hub passes `onKashrutChange`, else this list's alone.
export default function RaayonitCategorySheet({ title, offers, onClose: onExited, id, initialQuery = '', initialSub = 'all', kashrut: hubKashrut, onKashrutChange }: { title: string; offers: OfferDocument[]; onClose: () => void; /** The hub's Kashrut filter and where a change goes (the hub's rows and count follow it). */ kashrut?: KashrutFilter; onKashrutChange?: (k: KashrutFilter) => void; /** The row this list belongs to: with `initialQuery` and `initialSub`, what a tapped business leaves behind so coming back reopens the list as it was. */ id?: string; initialQuery?: string; initialSub?: string }) {
  const { t, lang, isRtl } = useLang()
  // The owner unmounts this sheet; it asks first so the exit (a swipe, the scrim, the close button) plays before it goes.
  const [open, setOpen] = useState(true)
  // Closing the list for good (X, scrim, swipe) forgets it; tapping a business leaves a ticket (id + search) before the sheet goes, so Back reopens it.
  const onClose = () => { clearModalTicket(); setOpen(false) }
  const [query, setQuery] = useState(initialQuery)
  const leave = () => { if (id) rememberModalTicket(id, query, category); setOpen(false) }
  const [category, setCategory] = useState<RaayonitCategoryId | 'all'>(() => (initialSub !== 'all' && offers.some((o) => raayonitCategoriesOf(o).includes(initialSub as RaayonitCategoryId)) ? (initialSub as RaayonitCategoryId) : 'all'))
  // A list spanning several categories (the details screen's every business) can be narrowed by category; one category's own list has nothing to narrow.
  const categories = useMemo(() => [...new Set(offers.map((o) => raayonitCategoryOf(o)))], [offers])
  const [ownKashrut, setOwnKashrut] = useState<KashrutFilter>(hubKashrut ?? 'all')
  const kashrut = onKashrutChange ? hubKashrut ?? 'all' : ownKashrut
  const setKashrut = (k: KashrutFilter) => { tick(); if (onKashrutChange) onKashrutChange(k); else setOwnKashrut(k) }
  const q = normalizeQuery(query)
  // Kashrut is offered only when this list (after its category pill, before the search) has a kosher venue: never on hotels or spas, and a pick
  // made on a food list never empties one without. The search is left out, so the control does not come and go while typing.
  const inCategory = useMemo(() => offers.filter((o) => category === 'all' || raayonitCategoriesOf(o).includes(category)), [offers, category])
  const kashrutShown = useMemo(() => hasKashrut(inCategory), [inCategory])
  const applied = kashrutShown ? kashrut : 'all'
  const shown = useMemo(() => inCategory.filter((o) => matchesKashrut(o, applied) && chainMatchesSearch(o, q, t, lang)), [inCategory, applied, q, t, lang])
  const footerWidth = cardFooterWidth(shown, lang)
  const { width } = useWindowDimensions()
  const cols = width >= 900 ? 4 : width >= 600 ? 3 : 2
  return (
    <SwipeSheet visible={open} onClose={onClose} onExited={onExited} scrimLabel={t('avatar_cancel')} style={styles.sheet}>
      <View style={styles.handle} />
      <View style={styles.head}>
        <AppText accessibilityRole="header" autoDir numberOfLines={2} style={styles.title}>{`${title} (${isolateLtr(String(shown.length))})`}</AppText>
        <Pressable accessibilityRole="button" accessibilityLabel={t('avatar_cancel')} onPress={onClose} hitSlop={8} style={styles.close}>
          <LineIcon name="close" size={20} color={colors.textMuted} strokeWidth={2} />
        </Pressable>
      </View>
      <View style={styles.search}>
        <LineIcon name="search" size={16} color={colors.textFaint} strokeWidth={2} />
        <TextInput value={query} onChangeText={setQuery} placeholder={t('raayonit_search_business')} placeholderTextColor={colors.textFaint} style={[styles.input, { textAlign: isRtl ? 'right' : 'left' }]} accessibilityLabel={t('raayonit_search_business')} returnKeyType="search" />
      </View>
      {kashrutShown && <View style={styles.kashrut} accessibilityRole="radiogroup" accessibilityLabel={t('filter_kashrut')}>
        {KASHRUT_FILTERS.map((k) => {
          const on = applied === k
          return (
            <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} accessibilityLabel={k === 'kosher' ? `${t('branch_kosher')}, ${t('filter_kashrut_kosher_hint')}` : t(KASHRUT_FILTER_LABEL_KEYS[k])} onPress={() => setKashrut(k)} style={[styles.kashrutItem, on && styles.kashrutItemOn]}>
              {/* A phone drops the icons and lets a long label take two lines, never an ellipsis. */}
              {k !== 'all' && cols > 2 && <LineIcon name="badgeCheck" size={14} color={on ? colors.kosher : colors.textMuted} strokeWidth={1.75} />}
              <AppText numberOfLines={2} style={[styles.kashrutText, on && styles.kashrutTextOn]}>{t(KASHRUT_FILTER_LABEL_KEYS[k])}</AppText>
            </Pressable>
          )
        })}
      </View>}
      {categories.length > 1 && (
        <ScrollView horizontal showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} overScrollMode="never" style={styles.pillScroll} contentContainerStyle={styles.pills}>
          {(['all', ...categories] as const).map((id) => (
            <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: category === id, checked: category === id }} onPress={() => setCategory(id)} style={[styles.pill, category === id && styles.pillOn]}>
              <AppText numberOfLines={1} style={[styles.pillText, category === id && styles.pillTextOn]}>{id === 'all' ? t('cats_all_categories') : raayonitCategoryShortName(id, lang)}</AppText>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {shown.length === 0 && <AppText accessibilityLiveRegion="polite" style={styles.empty}>{t('raayonit_no_results')}</AppText>}
      <SheetScrollView style={styles.gridScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.grid}>
        {shown.map((o) => <View key={o.id} style={{ width: `${100 / cols - 2}%` }}><ChainTile footerWidth={footerWidth} offer={o} dismiss={leave} /></View>)}
      </SheetScrollView>
    </SwipeSheet>
  )
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, height: '88%', ...webOnly({ width: '100%', maxWidth: 960, alignSelf: 'center' }) },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20, paddingBottom: 10 },
  title: { flex: 1, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, color: colors.heading },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  input: { flex: 1, minWidth: 0, fontSize: 15, color: colors.heading, paddingVertical: 0, ...webOnly({ outlineStyle: 'none' }) },
  // Kashrut: a compact segmented control under the search; the picked option is a white tab with green text.
  kashrut: { flexDirection: 'row', gap: 4, marginHorizontal: 16, marginBottom: 10, padding: 3, borderRadius: 12, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  kashrutItem: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 9, borderCurve: 'continuous', ...webOnly({ cursor: 'pointer' }) },
  kashrutItemOn: { backgroundColor: colors.white, shadowColor: '#0B1B3D', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  kashrutText: { flexShrink: 1, fontSize: 13, lineHeight: 16, fontWeight: '600', color: colors.textMuted, textAlign: 'center' },
  kashrutTextOn: { color: colors.kosher, fontWeight: '700' },
  // A ScrollView shrinks by default (flexShrink 1) inside the sheet's maxHeight, which squeezed the pills' bottom edge into the grid: the row keeps its own 44pt.
  pillScroll: { flexGrow: 0, flexShrink: 0, height: 44, marginBottom: 12 },
  pills: { alignItems: 'center', gap: 8, paddingVertical: 4, paddingStart: 16, paddingEnd: 24 },
  pill: { flexShrink: 0, minHeight: 36, maxWidth: 260, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white },
  pillOn: { borderColor: colors.brand, backgroundColor: colors.brand },
  pillText: { fontSize: 13, fontWeight: '600', color: '#334155' },
  pillTextOn: { color: '#FFFFFF' },
  empty: { paddingVertical: 24, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  // The sheet's height is locked (88%), so the grid takes the rest and scrolls inside it, whether it holds 74 businesses or one.
  gridScroll: { flex: 1, minHeight: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12, paddingHorizontal: 16, paddingBottom: 12 },
})
