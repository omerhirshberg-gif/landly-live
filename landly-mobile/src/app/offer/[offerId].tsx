import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import type Animated from 'react-native-reanimated'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { getOffer, getOfferDiscountPercent, isOfferAvailable, type OfferDocument } from '@shared/firebase/offers'
import { getClaimedPoolIds } from '@shared/firebase/vouchers'
import { variantDiscountPercent } from '@shared/offers/variants'
import { isRaayonitGeneralCard } from '@shared/offers/raayonitGate'
import { useChainBrands } from '@shared/offers/useChainBrands'
import { useOffers } from '@shared/offers/useOffers'
import { isRaayonitMultiChain } from '@shared/offers/multiChainNote'
import { useAuth } from '@shared/firebase/useAuth'
import { useWishlist } from '@shared/firebase/useWishlist'
import { formatLongDate, formatPrice } from '@shared/format'
import { redemptionSteps } from '@shared/offers/redemption'
import { isolateNumbersNoBreak } from '@shared/inventory/raayonitRedemption'
import { useLocalizedContent } from '@shared/i18n/useLocalizedContent'
import { navigationLinks } from '@shared/maps/navigation'
import { distinctDescription, offerTextSources } from '@shared/offers/offerText'
import { offerFullAddress } from '@shared/geo'
import { isSingleVenue, locationNoticeKind, shouldShowLocationNavigation } from '@shared/offers/locationVisibility'
import { ParticipatingChains, PerkReachLine, RedemptionGuide } from '../../components/PerkReach'
import IssuerAttribution from '../../components/IssuerAttribution'
import { isPooled } from '@shared/inventory/types'
import { RAAYONIT_ISSUER } from '@shared/payments/issuer'
import Accordion from '../../components/Accordion'
import AppText from '../../components/AppText'
import BrandLoader from '../../components/BrandLoader'
import ContentText from '../../components/ContentText'
import { OfferPageLayout } from '../../components/OfferHero'
import VariantSelector from '../../components/VariantSelector'
import TranslationNotice from '../../components/TranslationNotice'
import Button from '../../components/Button'
import LineIcon from '../../components/LineIcon'
import OfferTags from '../../components/OfferTags'
import RedemptionBadge from '../../components/RedemptionBadge'
import FlagshipEyebrow from '../../components/FlagshipEyebrow'
import NavigationButtons from '../../components/NavigationButtons'
import ScreenHeader from '../../components/ScreenHeader'
import { useLang } from '../../i18n/LangProvider'
import BrandStrip from '../../components/BrandStrip'
import { isChain, isFlagship, landlyOffers } from '@shared/offers/discoverTab'
import RaayonitChainNotes from '../../components/RaayonitChainNotes'
import BranchStrip from '../../components/BranchStrip'
import RedemptionCallout from '../../components/RedemptionCallout'
import { KashrutStatus } from '../../components/KashrutStatus'
import { variantForDenomination } from '@shared/home/superShowcase'
import ComingSoonNotice from '../../components/ComingSoonNotice'
import { cachedOffer, openOffer } from '../../lib/openOffer'
import OfferCarousel from '../../components/OfferCarousel'
import { superTavHeadline } from '@shared/offers/superTav'
import SectionHeader from '../../components/SectionHeader'
import BrandSpotlight from '../../components/BrandSpotlight'
import ChainOfferView from '../../components/ChainOfferView'
import { ChainsAccordion, MultiChainBonus } from '../../components/MultiChainCredit'
import { webOnly } from '../../lib/webStyles'
import { colors, radius } from '../../theme'

// One offer as its own screen (web: /offers/[offerId]), pushed from a perk
// card as a page flip (lib/pageFlip.ts): a full-screen swipe in the reading
// direction turns it back, the same as the back button. Laid out by
// components/OfferHero.tsx: the picture with back, share and the wishlist heart
// over it, then its name and the offer as the heading, the price with what it
// saves and the address with the ways to get there; under them the about,
// how-to-redeem and fine print folds. Buy pushes the native checkout
// (app/checkout/[offerId].tsx); a finished purchase replaces it with the new
// voucher, so coming back here re-runs the claim check on focus, turning the
// Buy button into the "already claimed" notice.
// A render error here shows the retry card; the rest of the app stays up.
export { default as ErrorBoundary } from '../../components/RouteErrorBoundary'

export default function OfferScreen() {
  const { t, lang } = useLang()
  const { offerId, denomination } = useLocalSearchParams<{ offerId: string; denomination?: string }>()
  const { user } = useAuth()
  const { isWishlisted, toggleWishlist } = useWishlist()
  // The tapped card's data first (if any); undefined while loading, null when missing.
  const [offer, setOffer] = useState<OfferDocument | null | undefined>(() => (offerId ? cachedOffer(offerId) : undefined))
  const [claimed, setClaimed] = useState<boolean | null>(null)
  const scroller = useRef<Animated.ScrollView>(null)
  const chainsAt = useRef<View>(null)
  // "See the chains": scrolls to the participating-chains fold and opens it.
  const [chainsOpen, setChainsOpen] = useState(false)
  const seeChains = () => {
    setChainsOpen(true)
    const target = chainsAt.current
    const list = scroller.current
    if (target && list) target.measureLayout(list as unknown as number, (_x, y) => (list as unknown as { scrollTo: (o: { y: number; animated: boolean }) => void }).scrollTo({ y: Math.max(0, y - 80), animated: true }), () => {})
  }
  // A multi-denomination offer: the voucher value picked (a pool id); empty = the first one that isn't already owned.
  const [pickedChoice, setPickedPool] = useState('')
  const [claimedPools, setClaimedPools] = useState<string[]>([])
  // Read once per mount, since render must stay pure.
  const [now] = useState(Date.now)
  // A showcase card opens this screen with its value (denomination=150): that value starts out picked.
  const denominationPool = offer?.variants?.length ? variantForDenomination(offer.variants, denomination)?.poolId ?? '' : ''
  const pickedPool = pickedChoice || denominationPool

  useEffect(() => {
    if (!offerId) return
    let cancelled = false
    getOffer(offerId)
      .then((next) => {
        if (!cancelled) setOffer(next)
      })
      .catch(() => {
        // Keep the card's data if there is any; otherwise show "not found".
        if (!cancelled) setOffer((current) => current ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [offerId])

  // The Raayonit Card has no offer screen of its own: it is bought from the hub (and Home) in one tap. A direct link lands there.
  const flagshipHere = !!offer && isFlagship(offer)
  useEffect(() => {
    if (flagshipHere) router.replace('/raayonit')
  }, [flagshipHere])

  const uid = user?.uid
  // A voucher from before variants belongs to the offer's default (first, cheapest) stock.
  const defaultPoolId = offer?.variants?.[0]?.poolId ?? null
  // A failed read leaves Buy available; checkout itself refuses a second claim.
  const fetchClaimed = useCallback(
    () => (uid && offerId ? getClaimedPoolIds(uid, offerId, defaultPoolId).catch(() => ({ any: false, pools: [] as string[] })) : Promise.resolve({ any: false, pools: [] as string[] })),
    [uid, offerId, defaultPoolId]
  )

  useFocusEffect(
    useCallback(() => {
      let cancelled = false
      fetchClaimed().then((next) => {
        if (cancelled) return
        setClaimed(next.any)
        setClaimedPools(next.pools)
      })
      return () => {
        cancelled = true
      }
    }, [fetchClaimed])
  )

  // Multi-denomination: the picked value, else the first one not already owned; the price, saving and checkout follow it.
  const variants = offer?.variants ?? []
  const multi = variants.length > 1
  // The multi-chain Raayonit voucher can be bought again, so a value the member owns stays open.
  const repeatable = !!offer && isRaayonitGeneralCard(offer)
  const takenPools = repeatable ? [] : claimedPools
  const freeVariants = variants.filter((v) => !takenPools.includes(v.poolId))
  const selected = variants.length > 0 ? (freeVariants.find((v) => v.poolId === pickedPool) ?? freeVariants[0] ?? variants[0]) : undefined
  const price = selected ? selected.priceAgorot / 100 : offer?.offerPrice ?? 0
  const original = selected ? selected.faceValueAgorot / 100 : offer?.originalPrice ?? 0
  const everyValueOwned = variants.length > 0 && freeVariants.length === 0
  const buy = () => {
    if (offer) router.push({ pathname: '/checkout/[offerId]', params: { offerId: offer.id, ...(selected ? { variant: selected.poolId } : {}) } })
  }

  const discount = offer ? (selected ? variantDiscountPercent(selected) : getOfferDiscountPercent(offer.originalPrice, offer.offerPrice)) : 0
  const saved = offer ? isWishlisted(offer.id) : false
  const remaining = offer && offer.totalQuantity !== null ? Math.max(offer.totalQuantity - offer.claimedCount, 0) : null
  const expired = !!offer?.expiryDate && offer.expiryDate.getTime() < now
  // The admin's text in the reader's language, with "Show original" (web: the perk page).
  const content = useLocalizedContent(offerTextSources(offer), offer?.translations, lang)
  // The business name has its own translations; one "Show original" switch flips both.
  const nameContent = useLocalizedContent({ businessName: offer?.businessName ?? '' }, offer?.businessTranslations, lang)
  const businessName = nameContent.text('businessName')
  const headline = superTavHeadline(offer, t('super_tav_headline'))
  const chainPage = !!offer && isChain(offer)
  // The brand tiles of a multi-chain pass: the offer's own index, else its chain names matched to the live brand offers, so a missing index never drops to plain text boxes.
  const chainSubject = useMemo(() => (offer ? { offerId: offer.id, perkScope: offer.perkScope, participatingChains: offer.participatingChains, allLiveBrands: true } : null), [offer])
  const liveBrands = useChainBrands(chainSubject)
  const chainBrands = offer?.brandIndex?.length ? offer.brandIndex : liveBrands
  const machine = content.machine || nameContent.machine
  const showingOriginal = content.showingOriginal || nameContent.showingOriginal
  const toggleOriginal = () => {
    content.toggleOriginal()
    nameContent.toggleOriginal()
  }
  const { offers: allOffers } = useOffers()
  // Other perks in the same category, never this one or a sold-out one. The brand's own are one tap away on its brand page.
  const moreInCategory = useMemo(() => {
    // A category is a GoLandly notion: a Raayonit voucher or chain has no "more in category", and a direct perk never lists Raayonit's.
    if (!offer || !allOffers || offer.fulfillmentType === 'raayonit_pool') return []
    return landlyOffers(allOffers).filter((o) => o.id !== offer.id && isOfferAvailable(o) && o.category === offer.category).slice(0, 12)
  }, [offer, allOffers])
  const title = content.text('title')
  const description = content.text('description')
  const descriptionText = distinctDescription(title.text, description.text)
  const instructions = content.text('redemptionInstructions')
  const terms = content.text('redemptionTerms')
  // The full address as Google writes it in the reader's language.
  // Only a single-location perk shows its address and navigation; a multi-branch one shows a notice instead.
  const showLocation = !!offer && shouldShowLocationNavigation(offer)
  const place = offer && showLocation ? offerFullAddress(offer, lang) : ''
  const noticeKind = offer ? locationNoticeKind(offer) : null
  // The stores or chains that honour the perk, when the admin listed any.
  // One venue: its address in the header and its own location section, never "1 store".
  const singleVenue = !!offer && isSingleVenue(offer)
  const venueLine = offer && singleVenue ? offerFullAddress(offer, lang) : ''
  const hasStoreList = noticeKind === 'chains' || noticeKind === 'stores' || (offer?.perkScope === 'multi_chain' && chainBrands.length > 0) || (singleVenue && !!offer?.branches?.length)
  const destination = offer ? { geo: offer.geo, placeId: offer.address?.placeId, address: place || offer.location } : null

  // A participating chain is not a voucher for one store: its screen sends the visitor to the Raayonit Card (/raayonit).
  if (offer && chainPage) return <ChainOfferView offer={offer} />

  if (!offer || isFlagship(offer)) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        {/* Only while loading, or when there is no such offer: a found offer floats its back button over the picture. */}
        <ScreenHeader fallback="/perks" />
        {offer === null ? (
          <View style={styles.notFound}>
            <AppText style={styles.notFoundTitle}>{t('offer_detail_not_found_title')}</AppText>
            <AppText style={styles.notFoundSub}>{t('offer_detail_not_found_sub')}</AppText>
          </View>
        ) : (
          <BrandLoader size="lg" fill />
        )}
      </SafeAreaView>
    )
  }

  const details = (
    <View>
        {isFlagship(offer) ? <FlagshipEyebrow /> : <OfferTags category={offer.category} method={offer.redemptionMethod} modes={offer.redemptionModes} showMethod={false} />}
        {/* A Super Tav leads with its value ("Super Tav — ₪100 Value"), the business on the line below; any other perk keeps business then deal. */}
        {chainPage ? (
          <>
            {/* A participating chain's page is the chain's: its name is the heading, with the note that it honours Super Tav. */}
            <AppText style={[styles.title, styles.titleAfterTags]} accessibilityRole="header">{businessName.text}</AppText>
            <View style={styles.honors}><LineIcon name="ticket" size={14} color={colors.brand} strokeWidth={1.75} /><AppText style={styles.honorsText}>{t('raayonit_honors_badge')}</AppText></View>
          </>
        ) : headline ? (
          <>
            <AppText style={[styles.title, styles.titleAfterTags]} accessibilityRole="header">{headline}</AppText>
            <AppText style={[styles.business, styles.businessBelow]}>{businessName.text}</AppText>
          </>
        ) : (
          <>
            <AppText style={[styles.business, styles.businessAfterTags]}>{businessName.text}</AppText>
            <ContentText contentLang={title.lang} style={styles.title} accessibilityRole="header">{title.text}</ContentText>
          </>
        )}

        {/* Its kashrut, right under the name: "Kosher Mehadrin · in all 48 branches", "Kosher in 4 of 7 branches", ... */}
        <KashrutStatus offer={offer} />
        {chainPage && !!headline && <AppText style={styles.valueLine}>{headline}</AppText>}
        {multi && <VariantSelector variants={variants} value={selected?.poolId ?? ''} onChange={setPickedPool} claimed={takenPools} launchPrices={repeatable} />}
        <View style={styles.priceRow}>
          <AppText ltr style={styles.price}>{formatPrice(price)}</AppText>
          {discount > 0 && <AppText ltr style={styles.original}>{formatPrice(original)}</AppText>}
          {discount > 0 && <AppText style={styles.saving}>{t('offer_you_save').replace('{amount}', formatPrice(original - price))}</AppText>}
        </View>

        {/* A Raayonit voucher: who issued it, and that it is a code (no QR) valid 5 years. Right under the title and price. */}
        {isPooled(offer.fulfillmentType) && (
          <View style={styles.issuerTop}>
            <IssuerAttribution issuer={RAAYONIT_ISSUER} note={t('offer_code_only_info')} />
          </View>
        )}
        {/* Bought through one brand, it is still a Multi-Chain Super Tav: also redeemable across the network. */}
        {isPooled(offer.fulfillmentType) && offer.perkScope !== 'multi_chain' && <MultiChainBonus onSeeChains={seeChains} />}

        {/* When it stops working: five years from purchase for a Raayonit voucher, else the offer's own date. */}
        {(isPooled(offer.fulfillmentType) || !!offer.expiryDate) && (
          <View style={styles.expiryRow} accessible>
            <LineIcon name="calendar" size={16} color={expired ? colors.danger : colors.textMuted} strokeWidth={1.75} />
            <AppText style={[styles.expiryRowText, expired && styles.expired]}>
              {isPooled(offer.fulfillmentType) ? t('card_valid_5_years') : t('offer_detail_expires').replace('{date}', formatLongDate(offer.expiryDate!, lang))}
            </AppText>
          </View>
        )}

        {/* Text-only pills of what the offer really states; they wrap. */}
        {remaining !== null && (
          <View style={styles.chips}>
            <View style={[styles.chip, styles.methodChip]}>
              <AppText style={[styles.chipText, styles.methodText]} numberOfLines={1}>{t('offer_detail_remaining').replace('{count}', String(remaining))}</AppText>
            </View>
          </View>
        )}

        {/* Signed out: the way in, as a plain divider row with the action at its end. */}
        {!user && (
          <View style={styles.loginRow}>
            <AppText style={styles.loginText}>{t('offer_login_prompt')}</AppText>
            <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.navigate('/login')} style={styles.loginLink}>
              <AppText style={styles.loginAction}>{t('offer_login_action')}</AppText>
            </Pressable>
          </View>
        )}

        <RedemptionCallout method={offer.redemptionMethod} bookingChannel={offer.bookingChannel} instructions={instructions.text} contentLang={instructions.lang} />

        {machine && <TranslationNotice showingOriginal={showingOriginal} onToggle={toggleOriginal} />}

        {/* The header's last row, right above the folds: the address, with the ways to get there at its end. */}
        {!showLocation && locationNoticeKind(offer) !== null && (
          <View style={styles.location}>
            <PerkReachLine offer={offer} />
          </View>
        )}
        {singleVenue && !showLocation && !!venueLine && !hasStoreList && (
          <View style={styles.location}>
            <View style={styles.address}>
              <LineIcon name="pin" size={14} color={colors.textFaint} strokeWidth={2} />
              <AppText autoDir style={styles.locationText}>{venueLine}</AppText>
            </View>
          </View>
        )}
        {showLocation && (!hasStoreList && !!place || (destination && !!navigationLinks(destination))) && (
          <View style={styles.location}>
            {!!place && (
              <View style={styles.address}>
                <LineIcon name="pin" size={14} color={colors.textFaint} strokeWidth={2} />
                <AppText style={styles.locationText}>{place}</AppText>
              </View>
            )}
            {destination && <NavigationButtons destination={destination} />}
          </View>
        )}

    </View>
  )

  const rest = (
    <View>
        <RaayonitChainNotes offer={offer} />
        <View ref={chainsAt} collapsable={false} style={styles.folds}>
          {hasStoreList && (
            <Accordion title={t(noticeKind === 'chains' ? 'perk_chains_title' : singleVenue ? 'perk_business_location' : 'perk_stores_title')} defaultOpen>
              {offer.perkScope === 'multi_chain' && chainBrands.length > 0 ? (
                <View style={{ gap: 14 }}><BrandStrip entries={chainBrands} /><RedemptionGuide offer={offer} /></View>
              ) : !!offer.branches?.length ? (
                <BranchStrip branches={offer.branches} brand={offer.brandName || offer.businessName || null} showChannel={offer.bookingChannel === 'mixed'} />
              ) : (
                <ParticipatingChains offer={offer} />
              )}
            </Accordion>
          )}
          {!!descriptionText && (
            <Accordion title={t('offer_about_title')} defaultOpen>
              <ContentText contentLang={description.lang} style={styles.description}>{descriptionText}</ContentText>
            </Accordion>
          )}
          <Accordion title={t('offer_how_title')} defaultOpen>
            {(() => {
              const steps = redemptionSteps(offer.redemptionMethod, instructions.text, t, isPooled(offer.fulfillmentType))
              // Numbers only for the merchant's own multi-line instructions, where order matters.
              const numbered = instructions.text.trim() !== '' && steps.length > 1
              return steps.map((step, i) => (
              <View key={i} style={styles.step} accessibilityLabel={numbered ? `${i + 1}. ${step}` : step} accessible>
                {numbered && (
                  <View style={styles.stepNumber}>
                    <AppText ltr style={styles.stepNumberText}>{i + 1}</AppText>
                  </View>
                )}
                {/* The merchant's own steps are in the content's language; the standard ones in the app's. */}
                <ContentText contentLang={instructions.text.trim() ? instructions.lang : null} style={styles.stepText}>{isolateNumbersNoBreak(step)}</ContentText>
              </View>
            ))
            })()}
          </Accordion>
          {!!terms.text && (
            <Accordion title={t('offer_fine_print_title')} defaultOpen>
              <ContentText contentLang={terms.lang} style={styles.terms}>{terms.text}</ContentText>
            </Accordion>
          )}
          {isPooled(offer.fulfillmentType) && offer.perkScope !== 'multi_chain' && <ChainsAccordion key={chainsOpen ? 'open' : 'closed'} defaultOpen={chainsOpen} />}
        </View>

        {/* The category rail between two hairline dividers (1pt, 24pt of air each side). */}
        {moreInCategory.length > 0 && (
          <View style={styles.categoryRail}>
            <SectionHeader title={t('offer_more_in_category')} action={t('perk_see_all_perks')} onAction={() => router.navigate({ pathname: '/perks', params: { cat: offer.category, brand: '', sort: '', kind: '' } })} />
            <OfferCarousel offers={moreInCategory} onOpen={openOffer} showDots={false} />
          </View>
        )}
        <BrandSpotlight offer={offer} />
    </View>
  )

  const action = claimed && !repeatable && (variants.length === 0 || everyValueOwned) ? (
    <View style={styles.claimed} accessibilityLiveRegion="polite">
      <LineIcon name="check" size={20} color={colors.success} strokeWidth={2.4} />
      <AppText style={styles.claimedTitle}>{t('offer_already_claimed_title')}</AppText>
      <Pressable accessibilityRole="link" onPress={() => router.navigate('/wallet')} hitSlop={8} style={styles.claimedLink}>
        <AppText style={styles.claimedLinkText}>{t('home_pass_cta')}</AppText>
      </Pressable>
    </View>
  ) : offer.comingSoon ? (
    // No live payment gateway: the perk stays visible, the purchase waits (never a dead-end checkout).
    <View style={styles.soon}>
      <ComingSoonNotice generic compact />
      <Button label={t('perk_purchase_soon_cta')} onPress={buy} disabled large />
    </View>
  ) : (
    <Button
      label={t('offer_buy_button').replace('{price}', formatPrice(price))}
      onPress={buy}
      busy={claimed === null}
      disabled={expired}
      large
    />
  )

  return (
    <OfferPageLayout
      offer={offer}
      offerId={offer.id}
      name={businessName.text}
      saved={saved}
      onToggleSaved={() => toggleWishlist(offer.id)}
      scrollRef={scroller}
      badges={
        <>
          {discount > 0 && (
            <View style={styles.ribbon}>
              <AppText ltr accessibilityLabel={t('offer_percent_off').replace('{n}', String(discount))} style={styles.ribbonText}>{`-${discount}%`}</AppText>
            </View>
          )}
          <RedemptionBadge method={offer.redemptionMethod} modes={offer.redemptionModes} />
        </>
      }
      details={details}
      rest={rest}
      action={action}
    />
  )
}

const styles = StyleSheet.create({
  categoryRail: { marginTop: 24, paddingVertical: 24, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#E2E8F0' },
  issuerTop: { alignSelf: 'stretch', marginTop: 20 },
  safe: { flex: 1, backgroundColor: colors.background },
  notFound: { alignItems: 'center', marginTop: 48, paddingHorizontal: 24 },
  notFoundTitle: { fontSize: 17, fontWeight: '700', color: colors.heading, textAlign: 'center', marginBottom: 4 },
  notFoundSub: { fontSize: 14, color: colors.body, textAlign: 'center' },
  // Web: components/discover/DiscountBadge.tsx (solid emerald-700, white text), tied to the picture's top end corner.
  ribbon: {
    backgroundColor: colors.discountBadge,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  ribbonText: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.white },
  chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 18 },
  // The chips share one shape: compact, softly rounded, text only.
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.sm, borderCurve: 'continuous', paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  methodChip: { flexShrink: 0, backgroundColor: colors.borderLight },
  methodText: { color: colors.body },
  business: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.body },
  honors: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  honorsText: { fontSize: 13, fontWeight: '600', color: colors.brand },
  valueLine: { marginTop: 14, fontSize: 14, fontWeight: '700', color: colors.heading },
  businessAfterTags: { marginTop: 8 },
  businessBelow: { marginTop: 4 },
  titleAfterTags: { marginTop: 8 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '800', color: colors.heading, marginTop: 4 },
  location: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
  address: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  locationText: { flex: 1, fontSize: 14, color: colors.textFaint },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 10, marginTop: 20 },
  price: { fontSize: 28, fontWeight: '800', color: colors.brand, fontVariant: ['tabular-nums'] },
  original: { fontSize: 17, color: colors.textFaint, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  // Web: text-emerald-700.
  saving: { fontSize: 14, fontWeight: '600', color: colors.discount },
  description: { fontSize: 15, lineHeight: 26, color: colors.body },
  expiredChip: { backgroundColor: '#FEF2F2' },
  expired: { color: colors.danger },
  folds: { marginTop: 28 },
  expiryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  expiryRowText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.body },
  loginRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 20, paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.borderLight },
  loginText: { flex: 1, fontSize: 13, lineHeight: 19, color: colors.body },
  loginLink: { minHeight: 44, justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  loginAction: { fontSize: 14, fontWeight: '800', color: colors.heading, textDecorationLine: 'underline' },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  stepNumber: { width: 24, height: 24, borderRadius: radius.pill, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNumberText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.brand, textAlign: 'center' },
  stepText: { flex: 1, fontSize: 13, lineHeight: 22, color: colors.body },
  terms: { fontSize: 13, lineHeight: 22, color: colors.textMuted },
  claimed: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 52 },
  claimedTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.heading },
  claimedLink: { minHeight: 44, justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  soon: { gap: 10 },
  claimedLinkText: { fontSize: 15, fontWeight: '700', color: colors.brand },
})
