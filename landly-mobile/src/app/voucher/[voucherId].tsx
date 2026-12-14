import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { redeemVoucherKey, subscribeToVoucher, type VoucherDocument } from '@shared/firebase/vouchers'
import { cancellationWindow } from '@shared/vouchers/cancellation'
import { voucherDisplayState, type VoucherDisplayState } from '@shared/vouchers/status'
import type { TranslationKey } from '@shared/i18n/translations'
import { formatNumericDate } from '@shared/format'
import { voucherDestination } from '@shared/member/voucherDestination'
import { locationNoticeKind } from '@shared/offers/locationVisibility'
import { REDEMPTION_METHOD_LABEL_KEYS, redemptionSteps } from '@shared/offers/redemption'
import { useLocalizedContent } from '@shared/i18n/useLocalizedContent'
import { offerTextSources } from '@shared/offers/offerText'
import { localizedBusinessName } from '@shared/business/businessText'
import AddToAppleWallet from '../../components/AddToAppleWallet'
import AddToGoogleWallet from '../../components/AddToGoogleWallet'
import AppText from '../../components/AppText'
import BrandLoader from '../../components/BrandLoader'
import ContentText from '../../components/ContentText'
import TranslationNotice from '../../components/TranslationNotice'
import LineIcon from '../../components/LineIcon'
import NavigationButtons from '../../components/NavigationButtons'
import BrandStrip from '../../components/BrandStrip'
import { ParticipatingChains, PerkReachLine, RedemptionGuide } from '../../components/PerkReach'
import { useChainBrands } from '@shared/offers/useChainBrands'
import VoucherCover from '../../components/VoucherCover'
import ContactActions from '../../components/ContactActions'
import VoucherTicket from '../../components/VoucherTicket'
import ScreenHeader from '../../components/ScreenHeader'
import { CodeReveal, QrReveal } from '../../components/VoucherReveal'
import BusinessPageNotice from '../../components/BusinessPageNotice'
import IssuerAttribution from '../../components/IssuerAttribution'
import VoucherBalance from '../../components/VoucherBalance'
import VoucherRules from '../../components/VoucherRules'
import Notice from '../../components/Notice'
import VoucherStatusBadge from '../../components/VoucherStatusBadge'
import { resolveVoucherRedemptionProgress } from '@shared/vouchers/redemptionProgress'
import { parseFulfillmentType } from '@shared/inventory/types'
import { superTavHeadline } from '@shared/offers/superTav'
import { ChainsAccordion, MultiChainCreditBox } from '../../components/MultiChainCredit'
import { isRaayonitMultiChain } from '@shared/offers/multiChainNote'
import MarkVoucherUsed from '../../components/MarkVoucherUsed'
import { cachedVoucher } from '../../lib/openVoucher'
import { useLang } from '../../i18n/LangProvider'
import { colors, radius } from '../../theme'

type Voucher = VoucherDocument & { id: string }

// Why a pass that can't be used any more shows no code.
const CLOSED_MESSAGE_KEYS: Record<Exclude<VoucherDisplayState, 'active'>, TranslationKey> = {
  redeemed: 'voucher_already_redeemed',
  cancelled: 'voucher_cancelled',
  refunded: 'voucher_refunded',
  expired: 'voucher_expired_notice',
}

// One voucher as its own screen (web: /member/vouchers/[voucherId]), pushed
// from a My Pass card as a page flip (lib/pageFlip.ts): a full-screen swipe
// in the reading direction turns it back, the same as the header's back
// button. The perk's photo and the business's logo up top, then a ticket: the business and
// the deal above a perforation, and below it the QR code and
// the numeric code -- each on the back of a card that turns over when tapped
// (components/VoucherReveal.tsx) -- then how to redeem, validity and terms, and the order number. Live from Firestore, so a pass
// the business redeems turns into the "already redeemed" notice in place.
// A render error here shows the retry card; the rest of the app stays up.
export { default as ErrorBoundary } from '../../components/RouteErrorBoundary'

export default function VoucherScreen() {
  const { t, lang } = useLang()
  const { voucherId } = useLocalSearchParams<{ voucherId: string }>()
  // undefined while loading; null when missing or someone else's (rules deny both alike).
  // A pass opened from My Pass draws at once from the copy handed over (src/lib/openVoucher.ts); the listener below keeps it live.
  const [voucher, setVoucher] = useState<Voucher | null | undefined>(() => (voucherId ? cachedVoucher(voucherId) : undefined))
  // Read once per mount, since render must stay pure.
  const [now] = useState(Date.now)

  useEffect(() => {
    if (!voucherId) return
    return subscribeToVoucher(voucherId, setVoucher)
  }, [voucherId])

  // A multi-chain pass shows its brands as logo tiles, found among the live brand offers (the voucher froze only the names).
  const brands = useChainBrands(voucher)
  const codeOnly = voucher?.redemptionKind === 'code_only'
  const state = voucher ? voucherDisplayState(voucher, now) : 'active'
  const live = state === 'active'
  const expired = state === 'expired'
  const voided = state === 'cancelled' || state === 'refunded'
  // A request under review locks the pass: no code, no QR, no Wallet, no "mark as used".
  const locked = live && voucher?.cancellationPending === true
  const cancellable = !!voucher && !locked && cancellationWindow(voucher, now) !== null
  // The voucher's own translation, frozen at purchase like its terms.
  const content = useLocalizedContent(offerTextSources(voucher), voucher?.translations, lang)
  const title = content.text('title')
  const instructions = content.text('redemptionInstructions')
  const terms = content.text('redemptionTerms')
  const businessName = voucher ? localizedBusinessName(voucher, lang).text : ''
  const headline = voucher ? superTavHeadline(voucher, t('super_tav_headline')) : null
  const { place, destination } = voucher ? voucherDestination(voucher, lang) : { place: '', destination: null }
  // A multi-chain pass: the title already names it, and one guide covers every chain (web: app/member/vouchers/[voucherId]/page.tsx).
  const multiChain = voucher?.perkScope === 'multi_chain'
  const guide = voucher?.universalRedemptionGuide
  const hasGuide = multiChain && !!(guide && (guide.he || guide.en))
  // The balance line only when it says something the value in the title doesn't: a partly used pass.
  const progress = voucher ? resolveVoucherRedemptionProgress(voucher) : null
  const showBalance = !!progress && !voided && !expired && (progress.remainingAgorot !== progress.faceValueAgorot || voucher?.status !== 'active')

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('voucher_page_title')} fallback="/wallet" />
      {voucher === undefined ? (
        <BrandLoader size="lg" fill />
      ) : voucher === null ? (
        <AppText style={styles.notFound}>{t('voucher_not_found')}</AppText>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
          <VoucherTicket
            top={
              <>
                <VoucherCover voucher={voucher} ratio={2} maxHeight={200} logoHeight={56} />
                <View style={styles.head}>
                  {/* Directly under the gift card: what is left, then until when. */}
                  {!voided && (voucher.expiresAt || showBalance) && (
                    <View style={styles.balanceBlock}>
                      {showBalance && <VoucherBalance voucher={voucher} variant="detail" />}
                      {voucher.expiresAt && (
                        <AppText style={[styles.balanceExpiry, expired && styles.expired]}>
                          {t(expired ? 'voucher_expired_on' : 'voucher_valid_until').split('{date}').map((part, i) => (i === 0 ? part : [<AppText key="d" ltr style={styles.balanceExpiryDate}>{formatNumericDate(voucher.expiresAt!)}</AppText>, part]))}
                        </AppText>
                      )}
                    </View>
                  )}
                  {/* A Super Tav leads with its value ("Super Tav — ₪100 Value"), the business on the line below; any other perk keeps business then deal. */}
                  {headline ? (
                    <>
                      <AppText style={styles.business} accessibilityRole="header">{headline}</AppText>
                      {!multiChain && <AppText style={styles.title}>{businessName}</AppText>}
                    </>
                  ) : (
                    <>
                      <AppText style={styles.business} accessibilityRole="header">{businessName}</AppText>
                      <ContentText contentLang={title.lang} style={styles.title}>{title.text}</ContentText>
                    </>
                  )}
                  {codeOnly && voucher.issuer && (
                    <View style={styles.issuer}>
                      <IssuerAttribution issuer={voucher.issuer} note={t('voucher_valid_years')} />
                    </View>
                  )}
                  <View style={styles.contact}><ContactActions websiteUrl={voucher.websiteUrl} phone={voucher.contactPhone} stack /></View>
                  {content.machine && <TranslationNotice showingOriginal={content.showingOriginal} onToggle={content.toggleOriginal} />}
                  {!destination && !place && locationNoticeKind(voucher) !== null && (
                    <View style={styles.address}>
                      <PerkReachLine offer={voucher} />
                    </View>
                  )}
                  {!destination && !place && (locationNoticeKind(voucher) === 'stores' || locationNoticeKind(voucher) === 'chains') && (
                    <View style={styles.stores}>
                      {brands.length > 0 ? <BrandStrip entries={brands} voucherId={voucher.id} /> : <ParticipatingChains offer={voucher} guide={false} />}
                    </View>
                  )}
                  {!!place && (
                    <View style={styles.address}>
                      <LineIcon name="pin" size={14} color={colors.textFaint} strokeWidth={1.75} />
                      <AppText style={styles.addressText}>{place}</AppText>
                    </View>
                  )}
                  {destination && (
                    <View style={styles.nav}>
                      <NavigationButtons destination={destination} wide />
                    </View>
                  )}
                  {/* Under the store's own branches: where else the voucher works (the whole Raayonit network). */}
                  {isRaayonitMultiChain(voucher) && voucher.perkScope !== 'multi_chain' && <ChainsAccordion />}
                </View>
              </>
            }
            stub={
              <>
                {locked ? (
                  <View accessibilityLiveRegion="polite">
                    <Notice message={`${t('cancel_pending')} ${t('cancel_pending_locked')}`} tone="info" />
                  </View>
                ) : live && codeOnly ? (
                  <>
                    {/* Raayonit: the code is the voucher. No QR code, no QR reveal. */}
                    <CodeReveal code={voucher.externalCode ?? voucher.redemptionCode} prominent />
                    {/* Immediately under the code: issued as a Multi-Chain Super Tav, valid here and across the network. */}
                    {isRaayonitMultiChain(voucher) && !multiChain && <MultiChainCreditBox />}
                    <AddToAppleWallet voucher={voucher} />
                    <AddToGoogleWallet voucher={voucher} />
                    <MarkVoucherUsed voucherId={voucher.id} />
                  </>
                ) : live ? (
                  <>
                    <QrReveal redeemKey={redeemVoucherKey(voucher)} />
                    <View style={styles.gap} />
                    <CodeReveal code={voucher.externalCode ?? voucher.redemptionCode} />
                    <AddToAppleWallet voucher={voucher} />
                    <AddToGoogleWallet voucher={voucher} />
                  </>
                ) : (
                  <View style={styles.closed} accessibilityLiveRegion="polite">
                    <VoucherStatusBadge state={state} centered />
                    <AppText style={styles.redeemed}>{t(CLOSED_MESSAGE_KEYS[state as Exclude<VoucherDisplayState, 'active'>])}</AppText>
                    {voucher.expiresAt && state !== 'redeemed' && (
                      <AppText style={styles.closedDate}>
                        {t('voucher_expiry_date').split('{date}').map((part, i) => (i === 0 ? part : [<AppText key="d" ltr style={styles.closedDate}>{formatNumericDate(voucher.expiresAt!)}</AppText>, part]))}
                      </AppText>
                    )}
                    {voided && <AppText style={styles.closedDate}>{t('voucher_refund_rule')}</AppText>}
                  </View>
                )}
                {cancellable && (
                  <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/voucher/cancel/[voucherId]', params: { voucherId: voucher.id } })} style={styles.cancelRow}>
                    <AppText style={styles.cancelText}>{t('cancel_action')}</AppText>
                  </Pressable>
                )}
                {/* Vouchers issued before order numbering have none to show. */}
                {voucher.displayOrderNumber && (
                  <View style={styles.orderRow}>
                    <AppText style={styles.orderLabel}>{t('success_order_number_label')}</AppText>
                    <AppText ltr selectable style={styles.orderNumber}>{voucher.displayOrderNumber}</AppText>
                  </View>
                )}
              </>
            }
          />

          {(live || state === 'redeemed' || !!terms.text) && (
            <View style={styles.panel}>
              {(live || state === 'redeemed') && <AppText style={styles.howTitle} accessibilityRole="header">{t('redeem_how_title')}</AppText>}
              {/* A multi-chain pass is redeemed with its issuer: the guide leads, ahead of the generic steps. */}
              {multiChain && (live || state === 'redeemed') && <View style={styles.guideBlock}><RedemptionGuide offer={voucher} /></View>}
              {(live || state === 'redeemed') && !hasGuide && (() => {
                const steps = redemptionSteps(voucher.redemptionMethod, instructions.text, t, codeOnly)
                // Numbers only for the merchant's own multi-line instructions, where order matters.
                const numbered = instructions.text.trim() !== '' && steps.length > 1
                return steps.map((step, i) => (
                  <View key={i} style={styles.step} accessibilityLabel={numbered ? `${i + 1}. ${step}` : step} accessible>
                    {numbered && (
                      <View style={styles.stepNumber}>
                        <AppText ltr style={styles.stepNumberText}>{i + 1}</AppText>
                      </View>
                    )}
                    <ContentText contentLang={instructions.text.trim() ? instructions.lang : null} style={styles.stepText}>{step}</ContentText>
                  </View>
                ))
              })()}
              {/* The steps above are the general terms; the business's own page has the exact ones. Only while the pass can still be used. */}
              {live && <BusinessPageNotice offerId={voucher.offerId} voucherId={voucher.id} multiChain={voucher.perkScope === 'multi_chain'} />}
              {(live || state === 'redeemed') && <View style={styles.rules}><VoucherRules type={codeOnly ? 'raayonit_pool' : parseFulfillmentType(voucher.fulfillmentType)} /></View>}
              {!!terms.text && (
                <>
                  <AppText style={styles.termsLabel} accessibilityRole="header">{t('voucher_redemption_terms_label')}</AppText>
                  <ContentText contentLang={terms.lang} style={styles.terms}>{terms.text}</ContentText>
                </>
              )}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  notFound: { fontSize: 15, color: colors.body, textAlign: 'center', marginTop: 48, paddingHorizontal: 24 },
  // The pass stays phone-sized on an unfolded foldable or a tablet: a centred
  // column no wider than the website's (max-w-xl, 576 plus the gutters), so
  // its 16:9 picture and the QR code never balloon.
  content: { width: '100%', maxWidth: 608, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32 },
  // Clears the logo's overhang (56pt tile, 40% of it below the cover).
  head: { paddingHorizontal: 20, paddingTop: 34, paddingBottom: 18 },
  business: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.3, color: colors.heading },
  title: { fontSize: 15, lineHeight: 23, fontWeight: '500', color: colors.body, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 8, marginTop: 18 },
  methodChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.brandTint, borderRadius: radius.chip, paddingHorizontal: 10, paddingVertical: 4 },
  methodText: { fontSize: 12, fontWeight: '600', color: colors.brand },
  validityRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stores: { marginTop: 12 },
  guideBlock: { marginBottom: 14 },
  rules: { marginTop: 20 },
  address: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 18 },
  addressText: { flex: 1, fontSize: 13, lineHeight: 20, color: colors.textMuted },
  nav: { marginTop: 16 },
  gap: { height: 16 },
  balanceBlock: { marginBottom: 20, alignItems: 'center', gap: 4 },
  balanceExpiry: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.textMuted, textAlign: 'center' },
  balanceExpiryDate: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.body, fontVariant: ['tabular-nums'] },
  expiryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14 },
  expiryLabel: { fontSize: 13, color: colors.textMuted },
  expiryDate: { fontSize: 14, fontWeight: '700', color: colors.textStrong, fontVariant: ['tabular-nums'] },
  contact: { marginTop: 20 },
  issuer: { marginTop: 20 },
  closed: { alignItems: 'center', gap: 8, padding: 16, borderRadius: radius.lg, backgroundColor: colors.background },
  redeemed: { fontSize: 14, fontWeight: '600', color: colors.body, textAlign: 'center' },
  closedDate: { fontSize: 13, lineHeight: 19, color: colors.textMuted, textAlign: 'center' },
  cancelRow: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  cancelText: { fontSize: 14, fontWeight: '600', color: colors.textMuted, textDecorationLine: 'underline', textAlign: 'center' },
  panel: { marginTop: 20, padding: 20, borderRadius: radius.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.borderLight },
  howTitle: { fontSize: 15, fontWeight: '700', color: colors.heading, marginBottom: 12 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  stepNumber: { width: 24, height: 24, borderRadius: radius.pill, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNumberText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.brand, textAlign: 'center' },
  stepText: { flex: 1, fontSize: 13, lineHeight: 22, color: colors.body },
  validity: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  expired: { color: colors.danger },
  termsLabel: { fontSize: 12, fontWeight: '700', color: colors.textStrong, marginTop: 20, marginBottom: 4 },
  terms: { fontSize: 13, lineHeight: 22, color: colors.textMuted },
  orderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.borderLight },
  orderLabel: { fontSize: 13, color: colors.textMuted },
  orderNumber: { fontSize: 14, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] },
})
