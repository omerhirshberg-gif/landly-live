import { memo, useCallback, useMemo, useState } from 'react'
import { type ImageSourcePropType, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { OfferDocument } from '@shared/firebase/offers'
import type { Lang } from '@shared/i18n/translations'
import { localizedBusinessName } from '@shared/business/businessText'
import { useLocalizedContent } from '@shared/i18n/useLocalizedContent'
import { isChain } from '@shared/offers/discoverTab'
import { filterFindBusiness, indexFindBusiness, validFindBusinessCategory, type FindBusinessCategory } from '@shared/offers/findBusinessFilter'
import { offerTextSources } from '@shared/offers/offerText'
import { raayonitCategoryName, raayonitCategoryOf, raayonitCategoryShortName, type RaayonitCategoryId } from '@shared/offers/raayonitCategories'
import { redemptionSteps, instructionSteps } from '@shared/offers/redemption'
import { normalizeQuery } from '@shared/perks/perksFilter'
import AppText from './AppText'
import BrandMedia from './BrandMedia'
import { brandImageSource } from '../lib/raayonitBrandImages'
import ContentText from './ContentText'
import DirectionalIcon from './DirectionalIcon'
import LineIcon from './LineIcon'
import ScalePressable from './ScalePressable'
import CategoryPillRail from './CategoryPillRail'
import SheetBoundary from './SheetBoundary'
import SwipeSheet, { SheetFlatList, SheetScrollView } from './SwipeSheet'
import { useLang } from '../i18n/LangProvider'
import { clearFindBusinessTicket, rememberFindBusinessTicket } from '../lib/findBusinessMemory'
import { openAfterSheet } from '../lib/openAfterSheet'
import { sheetHeightFor } from '../lib/sheetHeight'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

const MARK = require('../../assets/images/raayonit-logo.png') as ImageSourcePropType

// "Find your business" on a pass (web: components/member/FindBusinessDialog.tsx): a bottom sheet with a search over the businesses that honour
// the pass; picking one shows that business's own redemption steps and conditions in the sheet, so the buyer needn't leave the pass.
// `only` opens straight on one business (a single-business pass), with no list.
export default function FindBusinessSheet({ chains, only, voucherId, initialCategory = 'all', initialQuery = '', onClose: onExited }: { chains: OfferDocument[]; only?: OfferDocument; /** The pass: following a business to its screen leaves a ticket (pill and search) so coming back reopens this list. */ voucherId?: string; initialCategory?: string; initialQuery?: string; onClose: () => void }) {
  const { t, lang, isRtl } = useLang()
  // A fixed height: the sheet never shrinks or grows with 90, 1 or 0 results, so the header, search and pills stay put.
  const { height: windowHeight } = useWindowDimensions()
  const [picked, setPicked] = useState<OfferDocument | null>(only ?? null)
  // The owner unmounts this sheet; it asks first so the exit (a swipe, the scrim, the close button) plays before it goes.
  const [open, setOpen] = useState(true)
  // Closing by hand (X, scrim, swipe, Back) drops the remembered pill and search; only following a business to its screen keeps them.
  const onClose = () => { clearFindBusinessTicket(); setOpen(false) }
  const [query, setQuery] = useState(initialQuery)
  const index = useMemo(() => indexFindBusiness(chains, lang), [chains, lang])
  const [chosen, setCategory] = useState<FindBusinessCategory>(() => validFindBusinessCategory(initialCategory, index))
  // A category whose businesses have gone (the list reloaded) falls back to every business.
  const category = validFindBusinessCategory(chosen, index)
  const pillIds = useMemo(() => ['all', ...index.categories] as const, [index])
  const pillLabel = useCallback((id: string) => (id === 'all' ? t('raayonit_filter_all') : raayonitCategoryShortName(id as RaayonitCategoryId, lang)), [t, lang])
  const renderRow = useCallback(({ item }: { item: OfferDocument }) => <BusinessRow offer={item} lang={lang} onPick={setPicked} />, [lang])
  const q = normalizeQuery(query)
  const shown = useMemo(() => filterFindBusiness(index, category, q, t, lang), [index, category, q, t, lang])
  const canGoBack = !!picked && !only
  return (
    <SwipeSheet visible={open} onClose={onClose} onExited={onExited} onRequestClose={() => (canGoBack ? setPicked(null) : onClose())} scrimLabel={t('avatar_cancel')} style={[styles.sheet, { height: sheetHeightFor(windowHeight) }]}>
      <SheetBoundary onError={onClose}>
      <View style={styles.handle} />
      <View style={styles.head}>
        {canGoBack ? (
          <ScalePressable accessibilityRole="button" onPress={() => setPicked(null)} style={styles.back}>
            <DirectionalIcon name="chevronStart" size={16} color={colors.brand} strokeWidth={2} />
            <AppText style={styles.backText}>{t('voucher_biz_find_back')}</AppText>
          </ScalePressable>
        ) : (
          <AppText accessibilityRole="header" style={styles.title}>{t('voucher_biz_find_title')}</AppText>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={t('avatar_cancel')} onPress={onClose} hitSlop={8} style={styles.close}>
          <LineIcon name="close" size={20} color={colors.textMuted} strokeWidth={2} />
        </Pressable>
      </View>
      {picked ? (
        <BusinessDetail offer={picked} onClose={onClose} onLeave={() => { if (voucherId && !only) rememberFindBusinessTicket(voucherId, category, query) }} />
      ) : (
        <>
          <View style={styles.search}>
            <LineIcon name="search" size={16} color={colors.textFaint} strokeWidth={2} />
            <TextInput value={query} onChangeText={setQuery} placeholder={t('voucher_biz_find_search')} placeholderTextColor={colors.textFaint} style={[styles.input, { textAlign: isRtl ? 'right' : 'left' }]} />
          </View>
          {index.categories.length > 1 && <CategoryPillRail ids={pillIds} active={category} onSelect={(id) => setCategory(id as FindBusinessCategory)} labelOf={pillLabel} />}
          {/* Windowed: ninety-odd chains are never all mounted (each row is a native image view). */}
          <SheetFlatList
            data={shown}
            renderItem={renderRow}
            keyExtractor={keyOfOffer}
            style={styles.fill}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={5}
            ListEmptyComponent={<AppText accessibilityLiveRegion="polite" style={styles.empty}>{t('raayonit_no_results')}</AppText>}
          />
        </>
      )}
      </SheetBoundary>
    </SwipeSheet>
  )
}

const keyOfOffer = (o: OfferDocument) => o.id

// One business in the list. A photo fills its thumb; a logo is one flat bitmap on the thumb's ground (no blurred second copy).
const BusinessRow = memo(function BusinessRow({ offer, lang, onPick }: { offer: OfferDocument; lang: Lang; onPick: (o: OfferDocument) => void }) {
  const name = localizedBusinessName(offer, lang).text
  return (
    <ScalePressable accessibilityRole="button" accessibilityLabel={name} onPress={() => onPick(offer)} style={styles.row}>
      <View style={styles.thumb}>
        <BrandMedia source={brandImageSource(offer.imageUrl) ?? MARK} cover={!!offer.imageUrl && offer.logoKind === 'photo'} flat recyclingKey={offer.id} inset={8} />
      </View>
      <View style={styles.rowCopy}>
        <AppText autoDir numberOfLines={1} style={styles.rowName}>{name}</AppText>
        <AppText numberOfLines={1} style={styles.rowCat}>{raayonitCategoryName(raayonitCategoryOf(offer), lang)}</AppText>
      </View>
      <DirectionalIcon name="chevronEnd" size={16} color={colors.textFaint} strokeWidth={2} />
    </ScalePressable>
  )
})

// One business: its name, its own redemption steps and conditions, and a link to its full screen.
function BusinessDetail({ offer, onClose, onLeave }: { offer: OfferDocument; onClose: () => void; onLeave: () => void }) {
  const { t, lang } = useLang()
  const router = useRouter()
  const content = useLocalizedContent(offerTextSources(offer), offer.translations, lang)
  const instructions = content.text('redemptionInstructions')
  const terms = content.text('redemptionTerms')
  const steps = redemptionSteps(offer.redemptionMethod, instructions.text, t, isChain(offer))
  const hasOwn = instructionSteps(instructions.text).length > 0 || terms.text.trim() !== ''
  return (
    <SheetScrollView style={styles.fill} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.detail}>
      <View style={styles.rowPlain}>
        <View style={styles.thumb}>
          <BrandMedia source={brandImageSource(offer.imageUrl) ?? MARK} cover={!!offer.imageUrl && offer.logoKind === 'photo'} flat recyclingKey={offer.id} inset={8} />
        </View>
        <View style={styles.rowCopy}>
          <AppText autoDir numberOfLines={2} style={styles.detailName}>{localizedBusinessName(offer, lang).text}</AppText>
          <AppText numberOfLines={1} style={styles.rowCat}>{raayonitCategoryName(raayonitCategoryOf(offer), lang)}</AppText>
        </View>
      </View>
      <View style={styles.panel}>
        <AppText style={styles.howTitle} accessibilityRole="header">{t('redeem_how_title')}</AppText>
        {steps.map((step, i) => (
          <ContentText key={i} contentLang={instructions.text.trim() ? instructions.lang : null} style={styles.stepText}>{step}</ContentText>
        ))}
        {!!terms.text && (
          <>
            <AppText style={styles.termsLabel} accessibilityRole="header">{t('voucher_redemption_terms_label')}</AppText>
            <ContentText contentLang={terms.lang} style={styles.terms}>{terms.text}</ContentText>
          </>
        )}
      </View>
      {!hasOwn && <AppText style={styles.generic}>{t('voucher_biz_find_generic')}</AppText>}
      {raayonitCategoryOf(offer) === 'hotels' && !offer.bookingChannel && <AppText style={styles.hotel}>{t('raayonit_hotel_notice')}</AppText>}
      <Pressable accessibilityRole="link" onPress={() => openAfterSheet(onClose, () => { onLeave(); router.push({ pathname: '/offer/[offerId]', params: { offerId: offer.id } }) })} style={styles.link}>
        <AppText style={styles.linkText}>{t('voucher_biz_find_open')}</AppText>
      </Pressable>
    </SheetScrollView>
  )
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, ...webOnly({ width: '100%', maxWidth: 720, alignSelf: 'center' }) },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginBottom: 8 },
  fill: { flex: 1, minHeight: 0 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20, paddingBottom: 10 },
  title: { flex: 1, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, color: colors.heading },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  backText: { fontSize: 14, fontWeight: '600', color: colors.brand },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  input: { flex: 1, minWidth: 0, fontSize: 15, color: colors.heading, paddingVertical: 0, ...webOnly({ outlineStyle: 'none' }) },
  empty: { paddingVertical: 24, textAlign: 'center', fontSize: 14, color: colors.textMuted },
  list: { gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white },
  rowPlain: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 80, height: 56, borderRadius: 12, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#EEF2F7' },
  rowCopy: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 15, fontWeight: '700', color: colors.heading },
  rowCat: { fontSize: 13, color: colors.textMuted },
  detail: { paddingHorizontal: 16, paddingBottom: 12, gap: 14 },
  detailName: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3, color: colors.heading },
  panel: { padding: 16, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.borderLight, gap: 10 },
  howTitle: { fontSize: 15, fontWeight: '700', color: colors.heading },
  stepText: { fontSize: 13, lineHeight: 22, color: colors.body },
  termsLabel: { fontSize: 12, fontWeight: '700', color: colors.textStrong, marginTop: 6 },
  terms: { fontSize: 13, lineHeight: 22, color: colors.textMuted },
  generic: { fontSize: 13, lineHeight: 20, color: colors.textMuted },
  hotel: { padding: 12, borderRadius: 16, backgroundColor: '#FFFBEB', fontSize: 13, lineHeight: 20, color: '#78350F' },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '600', color: colors.brand },
})
