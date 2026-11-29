import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Image, Pressable, StyleSheet, TextInput, useWindowDimensions, View, type ImageSourcePropType } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { parseBusinessTranslations, localizedBusinessName } from '@shared/business/businessText'
import type { BrandIndexEntry } from '@shared/offers/branches'
import { brandCategories, brandCategoryMap, filterBrands, validBrandCategory, type BrandCategory } from '@shared/offers/brandCategoryFilter'
import { raayonitCategoryShortName, type RaayonitCategoryId } from '@shared/offers/raayonitCategories'
import { sortBrandsByReach } from '@shared/offers/resolveChainBrand'
import { useOffers } from '@shared/offers/useOffers'
import AppText from './AppText'
import DirectionalIcon from './DirectionalIcon'
import LineIcon from './LineIcon'
import CategoryPillRail from './CategoryPillRail'
import SheetBoundary from './SheetBoundary'
import SwipeSheet, { SheetFlatList } from './SwipeSheet'
import { useLang } from '../i18n/LangProvider'
import { secureImageUrl } from '../lib/imageSource'
import { bundledBrandImage } from '../lib/raayonitBrandImages'
import { clearBrandSheetTicket, peekBrandSheetTicket, rememberBrandSheetTicket } from '../lib/brandSheetMemory'
import { openAfterSheet } from '../lib/openAfterSheet'
import { sheetHeightFor } from '../lib/sheetHeight'
import useRailStart from '../lib/useRailStart'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const MARK = require('../../assets/images/raayonit-logo.png') as ImageSourcePropType

const RAIL_ITEM = 146 // tile 136 + gap 10, so every offset is known without measuring

// The brands a multi-chain pass works at, as a row of logo tiles: each shows its logo on a white stage, its name and how many
// branches honour the voucher, and opens that brand's own offer. A search narrows the row and "View all" lists every brand in
// a sheet. Each tile opens that chain's own page. Web: components/offers/BrandStrip.tsx.
export default function BrandStrip({ entries, voucherId }: { entries: BrandIndexEntry[]; /** The pass the strip sits on: the "Search brands" sheet's pill and search are remembered across a trip into a brand's screen. */ voucherId?: string }) {
  const { t, lang, isRtl } = useLang()
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [restored, setRestored] = useState<{ categoryId: string; query: string; n: number } | null>(null)
  const { offers } = useOffers()
  const categoryOf = useMemo(() => brandCategoryMap(offers), [offers])
  // Back from a brand's screen reopens the sheet the member left, with its pill and search.
  useFocusEffect(useCallback(() => {
    if (!voucherId) return
    const ticket = peekBrandSheetTicket(voucherId)
    if (ticket) { setRestored((r) => ({ categoryId: ticket.categoryId, query: ticket.query, n: (r?.n ?? 0) + 1 })); setAll(true) }
  }, [voucherId]))
  const named = useMemo(() => sortBrandsByReach(entries).map((e) => ({ ...e, label: localizedBusinessName({ businessName: e.name, businessTranslations: parseBusinessTranslations(e.nameTranslations) }, lang).text })), [entries, lang])
  const q = query.trim().toLowerCase()
  const shown = q ? named.filter((e) => e.label.toLowerCase().includes(q) || e.name.includes(query.trim())) : named
  const count = String(named.length)
  const railRef = useRef<FlatList<(typeof named)[number]>>(null)
  // A new search starts the rail back at its first brand (the start edge); never reacts to content size, so scrolling is never pulled back.
  useEffect(() => {
    railRef.current?.scrollToOffset({ offset: 0, animated: false })
  }, [q])
  const railLayout = useCallback((_: ArrayLike<unknown> | null | undefined, index: number) => ({ length: RAIL_ITEM, offset: RAIL_ITEM * index, index }), [])
  return (
    <View style={styles.wrap}>
      <View style={styles.search}>
        <LineIcon name="search" size={16} color={colors.textFaint} strokeWidth={2} />
        <TextInput value={query} onChangeText={setQuery} placeholder={t('brands_search')} placeholderTextColor={colors.textFaint} style={[styles.input, { textAlign: isRtl ? 'right' : 'left' }]} accessibilityLabel={t('brands_search')} returnKeyType="search" />
      </View>
      {shown.length === 0 ? (
        <AppText style={styles.empty}>{t('brands_no_results')}</AppText>
      ) : (
        <FlatList
          ref={railRef}
          horizontal
          // Hebrew: the rail is laid out left to right and inverted, so index 0 sits flush at the right (start) edge with offset 0.
          inverted={isRtl}
          getItemLayout={railLayout}
          data={shown}
          keyExtractor={(b) => b.offerId}
          renderItem={({ item }) => <View style={[styles.cell, { direction: isRtl ? 'rtl' : 'ltr' }]}><Tile entry={item} label={item.label} /></View>}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          style={styles.railList}
          contentContainerStyle={styles.rail}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          removeClippedSubviews={false}
        />
      )}
      <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={({ pressed }) => [styles.viewAll, pressed && styles.pressed]}>
        <AppText style={styles.viewAllText}>{t('brands_show_all_cta').replace('{count}', `\u2066${count}\u2069`)}</AppText>
        <DirectionalIcon name="chevronEnd" size={16} color={colors.brand} strokeWidth={2.2} />
      </Pressable>
      <AllBrands key={restored?.n ?? 0} visible={all && (!restored || offers != null)} onClose={() => setAll(false)} entries={named} categoryOf={categoryOf} voucherId={voucherId} initialCategory={restored?.categoryId} initialQuery={restored?.query} />
    </View>
  )
}

// Every brand image is shown whole, with an even margin inside its rounded box, so nothing touches or crosses the border.
// A photo, or any image in the sheet, sits in front of a soft blurred copy of itself (as the offer cards draw it);
// a logo in the row sits on the white stage.
function Logo({ entry, backdrop = false }: { entry: BrandIndexEntry; backdrop?: boolean }) {
  const [failed, setFailed] = useState(false)
  const own = !failed && !!entry.logoUrl
  const source = own ? bundledBrandImage(entry.logoUrl) ?? { uri: secureImageUrl(entry.logoUrl) } : MARK
  const blurred = own && (backdrop || !!entry.photo)
  return (
    <View style={blurred ? styles.backdrop : styles.fill}>
      {blurred && (
        <>
          <Image source={source} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={24} accessibilityIgnoresInvertColors />
          <View style={[StyleSheet.absoluteFill, styles.tint]} />
        </>
      )}
      <View style={styles.inset}>
        <Image source={source} style={styles.image} resizeMode="contain" onError={() => setFailed(true)} accessibilityIgnoresInvertColors />
      </View>
    </View>
  )
}

const countLabel = (t: (k: never) => string, n: number) => (n === 1 ? t('brands_one_branch' as never) : t('brands_branch_count' as never).replace('{count}', String(n)))

function Tile({ entry, label }: { entry: BrandIndexEntry; label: string }) {
  const { t } = useLang()
  const router = useRouter()
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={() => router.push({ pathname: '/offer/[offerId]', params: { offerId: entry.offerId } })} style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
      <View style={styles.stage}>
        <Logo entry={entry} />
      </View>
      <AppText autoDir numberOfLines={1} style={styles.name}>{label}</AppText>
      {entry.branchCount > 0 && <AppText style={styles.count}>{countLabel(t as never, entry.branchCount)}</AppText>}
    </Pressable>
  )
}

function AllBrands({ visible, onClose: onDismiss, entries, categoryOf, voucherId, initialCategory = 'all', initialQuery = '' }: { visible: boolean; onClose: () => void; entries: (BrandIndexEntry & { label: string })[]; categoryOf: ReadonlyMap<string, readonly RaayonitCategoryId[]>; voucherId?: string; initialCategory?: string; initialQuery?: string }) {
  const { t, lang, isRtl } = useLang()
  const router = useRouter()
  // A fixed height: the sheet never shrinks or grows with 90, 1 or 0 brands, so the search and pills stay put.
  const { height: windowHeight } = useWindowDimensions()
  const [query, setQuery] = useState(initialQuery)
  const categories = useMemo(() => brandCategories(entries, categoryOf), [entries, categoryOf])
  const [chosen, setCategory] = useState<BrandCategory>(() => validBrandCategory(initialCategory, categories))
  // A category whose brands have gone (the offers reloaded) falls back to every brand.
  const category = validBrandCategory(chosen, categories)
  const rows = useMemo(() => filterBrands(entries, category, query, categoryOf), [entries, category, query, categoryOf])
  const pillIds = useMemo(() => ['all', ...categories] as const, [categories])
  const pillLabel = useCallback((id: string) => (id === 'all' ? t('raayonit_filter_all') : raayonitCategoryShortName(id as RaayonitCategoryId, lang)), [t, lang])
  // Closing by hand (X, scrim, swipe) drops the remembered pill and search; only following a brand to its screen keeps them.
  const onClose = () => { clearBrandSheetTicket(); onDismiss() }
  return (
    <SwipeSheet visible={visible} onClose={onClose} scrimLabel={t('avatar_cancel')} style={[styles.sheet, { height: sheetHeightFor(windowHeight) }]}>
      <SheetBoundary onError={onClose}>
      <View style={styles.handle} />
      <View style={[styles.search, styles.sheetSearch]}>
        <LineIcon name="search" size={16} color={colors.textFaint} strokeWidth={2} />
        <TextInput value={query} onChangeText={setQuery} placeholder={t('brands_search')} placeholderTextColor={colors.textFaint} style={[styles.input, { textAlign: isRtl ? 'right' : 'left' }]} accessibilityLabel={t('brands_search')} />
      </View>
      {categories.length > 1 && <CategoryPillRail ids={pillIds} active={category} onSelect={(id) => setCategory(id as BrandCategory)} labelOf={pillLabel} />}
      <SheetFlatList
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        data={rows}
        numColumns={2}
        key="all-brands-2"
        keyExtractor={(e) => e.offerId}
        style={styles.list}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.grid}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        ListEmptyComponent={<AppText style={styles.empty}>{t('brands_no_results')}</AppText>}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="link" accessibilityLabel={item.label} onPress={() => openAfterSheet(onClose, () => { if (voucherId) rememberBrandSheetTicket(voucherId, category, query); router.push({ pathname: '/offer/[offerId]', params: { offerId: item.offerId } }) })} style={({ pressed }) => [styles.gridCell, pressed && styles.pressed]}>
            <View style={styles.gridStage}><Logo entry={item} backdrop /></View>
            <AppText autoDir numberOfLines={1} style={styles.name}>{item.label}</AppText>
            {item.branchCount > 0 && <AppText style={styles.count}>{countLabel(t as never, item.branchCount)}</AppText>}
          </Pressable>
        )}
      />
      </SheetBoundary>
    </SwipeSheet>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  sheetSearch: { marginHorizontal: 16, marginBottom: 8 },
  input: { flex: 1, fontSize: 15, color: colors.textStrong, paddingVertical: 0, ...webOnly({ outlineStyle: 'none' }) },
  railList: { direction: 'ltr' },
  rail: { paddingVertical: 2 },
  cell: { width: RAIL_ITEM, paddingEnd: 10 },
  tile: { width: 136, gap: 4, ...webOnly({ cursor: 'pointer' }) },
  pressed: { opacity: 0.7 },
  stage: { width: 136, height: 92, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fill: { width: '100%', height: '100%' },
  image: { width: '100%', height: '100%' },
  name: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.textStrong },
  count: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  empty: { fontSize: 14, lineHeight: 20, color: colors.textMuted, paddingVertical: 12, textAlign: 'center' },
  viewAll: { minHeight: 44, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: 'rgba(0,56,184,0.25)', backgroundColor: '#F0F7FF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16, ...webOnly({ cursor: 'pointer' }) },
  viewAllText: { fontSize: 14, fontWeight: '600', color: colors.brand, textAlign: 'center' },
  backdrop: { width: '100%', height: '100%', backgroundColor: '#F4F6F9', overflow: 'hidden' },
  tint: { backgroundColor: 'rgba(244,246,249,0.45)' },
  inset: { position: 'absolute', top: 12, left: 12, right: 12, bottom: 12 },
  grid: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  gridRow: { gap: 12 },
  gridCell: { flex: 1, maxWidth: '48.5%', gap: 4 },
  gridStage: { height: 92, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', overflow: 'hidden' },
  sheet: { backgroundColor: colors.surfaceContainer, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, ...webOnly({ width: '100%', maxWidth: 560, alignSelf: 'center' }) },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginBottom: 12 },
  list: { flex: 1, minHeight: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, ...webOnly({ cursor: 'pointer' }) },
  rowStage: { width: 72, height: 48, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', overflow: 'hidden' },
  rowCopy: { flex: 1, gap: 2 },
})
