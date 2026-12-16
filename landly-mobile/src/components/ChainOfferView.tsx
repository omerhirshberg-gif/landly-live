import { useMemo } from 'react'
import { Image, Pressable, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native'
import { router } from 'expo-router'
import type { OfferDocument } from '@shared/firebase/offers'
import { useAuth } from '@shared/firebase/useAuth'
import { useWishlist } from '@shared/firebase/useWishlist'
import { useRaayonitDisplay } from '@shared/flags/raayonitDisplayStore'
import { isolateLtr } from '@shared/home/superShowcase'
import { useLocalizedContent } from '@shared/i18n/useLocalizedContent'
import { isolateNumbersNoBreak } from '@shared/inventory/raayonitRedemption'
import { chainLayout } from '@shared/offers/chainLayout'
import { firstPhone, normalizeWebsiteUrl } from '@shared/offers/contact'
import { isFlagship } from '@shared/offers/discoverTab'
import { raayonitCategoryName, raayonitCategoryOf } from '@shared/offers/raayonitCategories'
import { locationNoticeKind } from '@shared/offers/locationVisibility'
import { localizedBranch } from '@shared/offers/branches'
import { RAAYONIT_HUB } from '@shared/offers/offerRoutes'
import { distinctDescription, offerTextSources } from '@shared/offers/offerText'
import { roundedCount } from '@shared/offers/raayonitPreview'
import { raayonitStartPrice } from '@shared/offers/raayonitStartPrice'
import { redemptionCalloutKey, redemptionSteps } from '@shared/offers/redemption'
import { useChainBrands } from '@shared/offers/useChainBrands'
import { useOffers } from '@shared/offers/useOffers'
import AppText from './AppText'
import BranchStrip from './BranchStrip'
import BrandStrip from './BrandStrip'
import Button from './Button'
import { kashrutIsShort } from '@shared/offers/kosher'
import ContactActions from './ContactActions'
import RedemptionBadge from './RedemptionBadge'
import ContentText from './ContentText'
import LineIcon from './LineIcon'
import { KashrutStatus } from './KashrutStatus'
import DirectionalIcon from './DirectionalIcon'
import OfferTags from './OfferTags'
import RaayonitChainNotes from './RaayonitChainNotes'
import { OfferPageLayout } from './OfferHero'
import { ParticipatingChains, PerkReachLine, RedemptionGuide } from './PerkReach'
import { useLang } from '../i18n/LangProvider'
import { useFitLine } from '../lib/useFitLine'
import { useLayout } from '../lib/useLayout'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

const ISSUER_LOGO = require('../../assets/images/raayonit-logo.png') as ImageSourcePropType
// Spaces that never break, so a phrase stays on one line.
const nbsp = (s: string) => s.replace(/ /g, '\u00a0')

// A participating Raayonit chain's screen (web: components/offers/ChainOfferView.tsx). It is not a voucher for this one store: no price, no
// discount ribbon, no denomination picker and no store-specific Buy. Laid out by OfferHero.tsx: the venue's picture, its details (name,
// "Accepts Raayonit Card", kashrut, website and phone), then the participating branches, how to redeem and the fine print, and the action that opens the Raayonit Card page.
export default function ChainOfferView({ offer }: { offer: OfferDocument }) {
  const { t, lang } = useLang()
  const { width } = useLayout()
  const { user } = useAuth()
  const { isWishlisted, toggleWishlist } = useWishlist()
  const saved = isWishlisted(offer.id)
  const display = useRaayonitDisplay()
  const { offers: all } = useOffers()
  const content = useLocalizedContent(offerTextSources(offer), offer.translations, lang)
  const nameContent = useLocalizedContent({ businessName: offer.businessName ?? '' }, offer.businessTranslations, lang)
  const chainSubject = useMemo(() => ({ offerId: offer.id, perkScope: offer.perkScope, participatingChains: offer.participatingChains, allLiveBrands: true }), [offer])
  const liveBrands = useChainBrands(chainSubject)
  const chainBrands = offer.brandIndex?.length ? offer.brandIndex : liveBrands

  const flagship = useMemo(() => (all ?? []).find(isFlagship) ?? null, [all])
  const total = useMemo(() => roundedCount((all ?? []).filter((o) => o.fulfillmentType === 'raayonit_pool' && !isFlagship(o)).length), [all])
  const cta = t('chain_card_cta').replace('{price}', isolateLtr(`₪${raayonitStartPrice(flagship)}`))
  // One footnote: where else the card works, then who issues it ("Valid here and at 230+ chains · Issued by Raayonit Ltd."). Each half keeps its
  // words together, so a narrow screen breaks only between the two, the dot then vanishes, and the logo stays beside the narrowed text.
  const [noteBefore = '', noteAfter = ''] = t('chain_card_note_short').split('{count}+')
  const issuedBy = t('chain_issued_by')
  const footnoteLabel = `${noteBefore}${total}+${noteAfter} · ${issuedBy}`
  const footnoteFit = useFitLine(footnoteLabel)
  const seeAll = t('chain_all_chains').replace('{count}+', isolateLtr(`${total}+`))
  const openHub = () => router.push(RAAYONIT_HUB)
  // The buy button goes to the buy step (the card with its values), not the hub, as the hub's own "Order voucher" does.
  const openCard = () => router.push('/raayonit-card')

  const name = nameContent.text('businessName')
  const description = content.text('description')
  const descriptionText = distinctDescription(content.text('title').text, description.text)
  const instructions = content.text('redemptionInstructions')
  const terms = content.text('redemptionTerms')
  // A hotel booked only through Raayonit shows Raayonit's reservations line in place of its own number.
  const raayonitBooking = offer.bookingChannel === 'raayonit'
  const kosher = (offer.kosherBranchCount ?? 0) > 0
  const contact = !!normalizeWebsiteUrl(offer.websiteUrl) || raayonitBooking || !!firstPhone(offer.contactPhone)
  const noticeKind = locationNoticeKind(offer)
  const hasBranches = !!offer.branches?.length
  const hasList = hasBranches || noticeKind === 'chains' || noticeKind === 'stores' || (offer.perkScope === 'multi_chain' && chainBrands.length > 0)
  const steps = redemptionSteps(offer.redemptionMethod, instructions.text, t, true)
  const numbered = instructions.text.trim() !== '' && steps.length > 1
  // Tablets and foldables (>= 600pt) lay the redeem card out in two columns.
  const wide = width >= 600
  // A venue with one branch says where it is; one with several says how far the card reaches.
  const only = offer.branches?.length === 1 ? localizedBranch(offer.branches[0]!, lang) : null
  const where = only ? [only.address, only.city].filter((part, i, all) => part && (i === 0 || !all[0]?.includes(part))).join(', ') : ''
  // One row with a hairline between the two when it fits: a short kashrut label, or a tablet. A longer one on a phone takes its own centred line.
  const metaInline = kosher && (wide || kashrutIsShort(offer))

  // "How to redeem" and "Redemption terms" as one full-width editorial card; wide screens split it into two columns
  // (steps first, terms second, mirrored by the row direction in Hebrew), with a hairline between them.
  const layout = chainLayout({ hasList, hasAbout: !!descriptionText, hasTerms: !!terms.text })
  const split = wide && layout.redeem === 'split'
  const stepsBlock = (
    <View style={[styles.redeemCol, split && styles.flex1]}>
      <AppText accessibilityRole="header" style={styles.h2}>{t('offer_how_title')}</AppText>
      {offer.bookingChannel && (
        <View style={styles.channel}>
          <LineIcon name={offer.bookingChannel === 'direct' ? 'building' : offer.bookingChannel === 'raayonit' ? 'phoneCall' : 'calendar'} size={14} color={colors.brand} strokeWidth={1.75} />
          <AppText style={styles.channelText}>{t(redemptionCalloutKey(offer.redemptionMethod, offer.bookingChannel))}</AppText>
        </View>
      )}
      <View style={{ gap: 10 }}>
        {steps.map((step, i) => (
          <View key={i} style={styles.step} accessible accessibilityLabel={numbered ? `${i + 1}. ${step}` : step}>
            {numbered && <View style={styles.stepNumber}><AppText ltr style={styles.stepNumberText}>{i + 1}</AppText></View>}
            <ContentText contentLang={instructions.text.trim() ? instructions.lang : null} style={styles.stepText}>{isolateNumbersNoBreak(step)}</ContentText>
          </View>
        ))}
      </View>
    </View>
  )
  const termsBlock = terms.text ? (
    <View style={[styles.redeemCol, split && styles.flex1]}>
      <AppText accessibilityRole="header" style={styles.h2}>{t('voucher_redemption_terms_label')}</AppText>
      <ContentText contentLang={terms.lang} style={styles.body}>{isolateNumbersNoBreak(terms.text)}</ContentText>
    </View>
  ) : null
  const redeem = (
    <View style={[styles.card, styles.redeemCard, split && styles.redeemSplit]}>
      {stepsBlock}
      {termsBlock && <View style={split ? styles.vRule : styles.hRule} />}
      {termsBlock}
    </View>
  )

  const listCard = hasList ? (
    <View style={[styles.card, wide && layout.info === 'pair' && styles.pairCell]}>
      <AppText accessibilityRole="header" style={styles.h2}>{t(noticeKind === 'chains' ? 'perk_chains_title' : 'perk_stores_title')}</AppText>
      {offer.perkScope === 'multi_chain' && chainBrands.length > 0 ? (
        <View style={{ gap: 14 }}><BrandStrip entries={chainBrands} /><RedemptionGuide offer={offer} /></View>
      ) : hasBranches ? (
        <BranchStrip branches={offer.branches!} brand={offer.brandName || offer.businessName || null} showChannel={offer.bookingChannel === 'mixed'} />
      ) : (
        <ParticipatingChains offer={offer} />
      )}
    </View>
  ) : null

  const aboutCard = descriptionText ? (
    <View style={[styles.card, wide && layout.info === 'pair' && styles.pairCell]}>
      <AppText accessibilityRole="header" style={styles.h2}>{t('offer_about_title')}</AppText>
      <ContentText contentLang={description.lang} style={styles.body}>{descriptionText}</ContentText>
    </View>
  ) : null

  const details = (
    <View style={styles.header}>
      {/* Three quiet bands: who it is (category, name), what holds here (the card it accepts, its kashrut, where), and how to reach it
          (two equal 44pt buttons) after a hairline. One muted footnote closes it: where else the card works and who issues it. */}
      <View style={styles.identity}>
        <OfferTags categoryName={raayonitCategoryName(raayonitCategoryOf(offer), lang)} category={offer.category} method={offer.redemptionMethod} modes={offer.redemptionModes} bookingChannel={offer.bookingChannel} showMethod={false} />
        <AppText autoDir accessibilityRole="header" style={styles.title}>{name.text}</AppText>
      </View>
      <View style={[styles.meta, !metaInline && styles.metaStacked]}>
        <View style={styles.metaRow}>
          <LineIcon name="ticket" size={16} color={colors.brand} strokeWidth={1.75} />
          <AppText style={styles.metaText}>{t('businesses_accepts')}</AppText>
        </View>
        {metaInline && <View style={styles.metaDivider} accessibilityElementsHidden importantForAccessibility="no" />}
        <KashrutStatus offer={offer} inline oneLine style={styles.kashrut} />
      </View>
      {where ? (
        <View style={styles.where}>
          <LineIcon name="pin" size={14} color={colors.textFaint} strokeWidth={2} />
          <AppText autoDir style={styles.whereText}>{where}</AppText>
        </View>
      ) : noticeKind !== null ? <PerkReachLine offer={offer} /> : null}
      {contact && <View style={styles.rule} />}
      {contact && <ContactActions websiteUrl={offer.websiteUrl} phone={offer.contactPhone} raayonitBooking={raayonitBooking} equal />}
      <View style={[styles.footnote, !contact && styles.footnoteRuled]} accessible accessibilityLabel={footnoteLabel}>
        {display && <View style={styles.issuerLogoFrame}><Image source={ISSUER_LOGO} style={styles.issuerLogo} resizeMode="contain" accessible={false} /></View>}
        <AppText {...footnoteFit.text} style={[styles.footnoteText, footnoteFit.text.style]}>
          {nbsp(noteBefore)}<Text style={styles.ltr}>{isolateLtr(`${total}+`)}</Text>{nbsp(noteAfter)}
          <Text style={footnoteFit.hidden(0) ? styles.dotHidden : null}>{'\u00a0·'}</Text>{' '}{nbsp(issuedBy)}
        </AppText>
      </View>
    </View>
  )

  const rest = (
    <View style={styles.stack}>
      <RaayonitChainNotes offer={offer} />

      {/* One order on every chain page: the store list beside "About the business" (either alone spans the row), then the full-width redeem card. */}
      {layout.info === 'pair' && wide ? <View style={styles.pair}>{listCard}{aboutCard}</View> : <>{listCard}{aboutCard}</>}

      {redeem}

      <Pressable accessibilityRole="link" onPress={openHub} style={({ pressed }) => [styles.seeAll, pressed && styles.pressed]}>
        <AppText style={styles.seeAllText}>{seeAll}</AppText>
        <DirectionalIcon name="chevronEnd" size={16} color={colors.brand} strokeWidth={2} />
      </Pressable>
    </View>
  )

  return (
    <OfferPageLayout
      offer={offer}
      offerId={offer.id}
      name={name.text}
      saved={saved}
      onToggleSaved={() => (user ? toggleWishlist(offer.id) : router.navigate('/login'))}
      badges={<RedemptionBadge method={offer.redemptionMethod} modes={offer.redemptionModes} bookingChannel={offer.bookingChannel} />}
      details={details}
      rest={rest}
      action={<Button label={cta} onPress={openCard} large />}
      endPadding={10}
    />
  )
}

const styles = StyleSheet.create({
  stack: { gap: 16, marginTop: 24 },
  // 16pt between the bands, everything on the reading direction's start side.
  header: { gap: 16, alignItems: 'stretch' },
  identity: { alignItems: 'flex-start', gap: 2 },
  where: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  whereText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textMuted },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '800', letterSpacing: -0.4, color: colors.heading },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10, rowGap: 4 },
  metaStacked: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'flex-start', rowGap: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  metaText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.brand },
  metaDivider: { width: StyleSheet.hairlineWidth * 2, height: 14, backgroundColor: '#CBD5E1' },
  // The badge sits on the kashrut text's first line (KashrutStatus), so a wrapped second line never leaves it floating between the two.
  kashrut: { alignSelf: 'auto', alignItems: 'flex-start', gap: 6, maxWidth: '100%' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: '#E2E8F0' },
  footnote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  // No buttons: the hairline moves above the footnote, so it still stands apart from the rows over it.
  footnoteRuled: { paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E2E8F0' },
  // A 20pt square tile, the portrait logo (248 x 442) whole inside it.
  issuerLogoFrame: { width: 20, height: 20, borderRadius: 5, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  issuerLogo: { width: 9, height: 16 },
  footnoteText: { flexShrink: 1, minWidth: 0, fontSize: 12, lineHeight: 16, color: colors.textMuted, textAlign: 'auto' },
  ltr: { writingDirection: 'ltr' },
  dotHidden: { color: 'transparent' },
  card: { gap: 12, padding: 16, borderRadius: 24, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  h2: { fontSize: 18, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3, color: colors.heading },
  body: { fontSize: 15, lineHeight: 22, color: colors.textStrong },
  // The redeem card: one editorial surface spanning the column and, from 600pt with terms, splitting steps | terms with a hairline (row direction mirrors in Hebrew);
  // the store list and "About the business" share a row on wide screens and stretch to the same height.
  redeemCard: { gap: 16 },
  redeemSplit: { flexDirection: 'row', alignItems: 'stretch', gap: 24 },
  redeemCol: { gap: 12 },
  flex1: { flex: 1 },
  hRule: { height: StyleSheet.hairlineWidth, backgroundColor: '#E2E8F0' },
  vRule: { width: StyleSheet.hairlineWidth, backgroundColor: '#E2E8F0' },
  pair: { flexDirection: 'row', alignItems: 'stretch', gap: 16 },
  pairCell: { flex: 1 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  stepNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.brandTint, alignItems: 'center', justifyContent: 'center' },
  stepNumberText: { fontSize: 13, fontWeight: '800', color: colors.brand },
  channel: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  channelText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.brand },
  stepText: { flex: 1, fontSize: 15, lineHeight: 22, color: colors.textStrong },
  seeAll: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, ...webOnly({ cursor: 'pointer' }) },
  seeAllText: { fontSize: 14, fontWeight: '700', color: colors.brand },
  pressed: { opacity: 0.6 },
})
