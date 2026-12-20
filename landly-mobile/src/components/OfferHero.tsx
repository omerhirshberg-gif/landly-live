import { useState, type ReactNode, type Ref } from 'react'
import { StyleSheet, View, type ImageSourcePropType } from 'react-native'
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRaayonitDisplay } from '@shared/flags/raayonitDisplayStore'
import { heroBadgeLogo, heroMedia, type HeroMedia, type HeroOffer } from '@shared/offers/heroMedia'
import AppText from './AppText'
import Corner from './Corner'
import GlassBackButton from './GlassBackButton'
import GlassHeartButton from './GlassHeartButton'
import GlassShareButton from './GlassShareButton'
import MerchantBadge from './MerchantBadge'
import Picture, { type SafeImageSource } from './SafeImage'
import { goBack } from './ScreenHeader'
import { useLang } from '../i18n/LangProvider'
import { secureImageUrl } from '../lib/imageSource'
import { bundledBrandImage, badgeLogoLink } from '../lib/raayonitBrandImages'
import { useLayout } from '../lib/useLayout'
import { colors } from '../theme'

// An offer's own screen, both kinds (app/offer/[offerId].tsx and ChainOfferView.tsx; web: components/offers/OfferHero.tsx).
// Below 1024pt: the hero runs edge to edge under the status bar, the content rises over its foot as a white sheet and the
// action is pinned above the home indicator. From 1024pt: the hero and the details (with the action) stand side by side,
// 1.15 to 1, and everything else spans the full width under them. What the hero shows is lib/offers/heroMedia.ts.

const ISSUER_LOGO = require('../../assets/images/raayonit-logo.png') as ImageSourcePropType

const WIDE_FROM = 1024
const TABLET_FROM = 600
const TABLET_HERO_MAX = 360
const SHEET_OVERLAP = 24
const WIDE_MAX = 1280
const WIDE_PADDING = 40
const WIDE_GAP = 40
const MEDIA_SHARE = 1.15
const CONTROL = 44

function sourceOf(raw: string): SafeImageSource | null {
  const bundled = bundledBrandImage(raw)
  if (bundled) return bundled
  const uri = secureImageUrl(raw)
  return uri ? { uri } : null
}

type Size = { width: number; height: number }
type Scroller = Animated.ScrollView

/** The offer's hero media, with what the pictures report back: their size once loaded, or that they failed. */
export function useHeroMedia(offer: HeroOffer) {
  const [sizes, setSizes] = useState<Record<string, Size>>({})
  const [failed, setFailed] = useState<string[]>([])
  const display = useRaayonitDisplay()
  const image = (offer.imageUrl ?? '').trim()
  const logo = (offer.businessLogoUrl ?? '').trim()
  // A link the device cannot load at all counts as failed.
  const unusable = [image, logo].filter((raw) => raw && !sourceOf(raw))
  const decided = heroMedia(offer, sizes[image] ?? null, [...failed, ...unusable])
  const media: HeroMedia = decided.kind === 'issuer' && !display ? { kind: 'name' } : decided
  const src = media.kind === 'photo' || media.kind === 'logo' ? media.src : ''
  return {
    media,
    source: media.kind === 'issuer' ? ISSUER_LOGO : src ? sourceOf(src) : null,
    size: sizes[src] ?? null,
    badgeLogo: heroBadgeLogo(offer, media),
    onLoad: (e: { source: Size }) => {
      const { width, height } = e.source
      if (src && width && height && (sizes[src]?.width !== width || sizes[src]?.height !== height)) setSizes((all) => ({ ...all, [src]: { width, height } }))
    },
    onError: () => {
      if (src) setFailed((all) => (all.includes(src) ? all : [...all, src]))
    },
  }
}

type HeroState = ReturnType<typeof useHeroMedia>

const tileSide = (screen: number) => (screen < 400 ? 176 : screen < WIDE_FROM ? 200 : screen < 1280 ? 240 : 280)

/** The picture itself, filling its parent. `insetTop` and `insetBottom` are the parts of the frame the status bar and the sheet cover. */
export function HeroMediaView({ state, name, width, side, insetTop = 0, insetBottom = 0 }: { state: HeroState; name: string; width: number; side: number; insetTop?: number; insetBottom?: number }) {
  const { media, source, size } = state
  const events = { onLoad: state.onLoad, onError: state.onError }
  if (media.kind === 'name' || !source) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.named, { paddingTop: insetTop, paddingBottom: insetBottom }]}>
        <AppText autoDir numberOfLines={3} style={[styles.nameText, side < 120 && styles.nameTextSmall]}>{name}</AppText>
      </View>
    )
  }
  if (media.kind === 'photo' && media.fit === 'cover') {
    return <Picture source={source} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={150} {...events} accessibilityLabel={name} accessibilityIgnoresInvertColors />
  }
  const ratio = Math.min(1.8, Math.max(0.75, size ? size.width / size.height : 1))
  return (
    <View style={StyleSheet.absoluteFill}>
      <Mirror source={source} strong={media.kind === 'photo'} />
      {media.kind === 'photo' ? (
        <View style={[StyleSheet.absoluteFill, { paddingTop: insetTop, paddingBottom: insetBottom }]}>
          <Picture source={source} style={styles.fillImage} contentFit="contain" cachePolicy="memory-disk" transition={150} {...events} accessibilityLabel={name} accessibilityIgnoresInvertColors />
        </View>
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.centred, { paddingTop: insetTop, paddingBottom: insetBottom }]}>
          <View style={[styles.tile, { height: side, width: Math.min(side * ratio, width * 0.8) }]}>
            <View style={styles.tileClip}>
              <Picture source={source} style={styles.fillImage} contentFit="contain" cachePolicy="memory-disk" transition={150} {...events} accessibilityLabel={name} accessibilityIgnoresInvertColors />
            </View>
          </View>
        </View>
      )}
    </View>
  )
}

// A blurred copy of the picture itself under a soft tint, drawn at an eighth of the frame and scaled up (as BrandMedia does).
function Mirror({ source, strong }: { source: SafeImageSource; strong: boolean }) {
  return (
    <>
      <View pointerEvents="none" style={styles.mirror} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Picture source={source} style={[styles.mirrorSmall, { opacity: strong ? 0.55 : 0.15 }]} contentFit="cover" cachePolicy="memory-disk" blurRadius={3} accessible={false} accessibilityIgnoresInvertColors />
      </View>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: strong ? 'rgba(244, 246, 249, 0.35)' : 'rgba(244, 246, 249, 0.55)' }]} />
    </>
  )
}

export function OfferPageLayout({
  offer,
  offerId,
  name,
  saved,
  onToggleSaved,
  badges,
  details,
  rest,
  action,
  scrollRef,
  endPadding = 22,
}: {
  offer: HeroOffer
  offerId: string
  name: string
  saved: boolean
  onToggleSaved: () => void
  /** Stacked at the hero's bottom end: how it is redeemed, a discount. */
  badges: ReactNode
  /** The header block: beside the hero when wide, at the top of the sheet otherwise. */
  details: ReactNode
  /** Everything under it, full width. */
  rest: ReactNode
  /** The primary action: pinned to the foot of the screen, or the last row of the details when wide. */
  action: ReactNode
  scrollRef?: Ref<Scroller>
  /** The space under the last row, above the pinned action. A page ending in a 44pt text link passes less: the link brings its own. */
  endPadding?: number
}) {
  const { t } = useLang()
  const insets = useSafeAreaInsets()
  const { width, height: windowHeight, paddingLeft, paddingRight } = useLayout()
  const state = useHeroMedia(offer)
  const wide = width >= WIDE_FROM
  const stage = Math.min(width - insets.left - insets.right, WIDE_MAX) - WIDE_PADDING * 2
  const mediaWidth = wide ? Math.round(((stage - WIDE_GAP) * MEDIA_SHARE) / (MEDIA_SHARE + 1)) : width
  const top = wide ? 0 : insets.top
  const heroHeight = wide
    ? Math.round(mediaWidth * 0.75)
    : (width >= TABLET_FROM ? Math.min(TABLET_HERO_MAX, Math.round(windowHeight * 0.6)) : Math.round(width * 0.75)) + top

  // Below 1024pt the hero stretches when pulled down past the top and trails the scroll going up; from 1024pt it stays in
  // view while the taller details column scrolls beside it.
  const scrollY = useSharedValue(0)
  const detailsHeight = useSharedValue(0)
  const reducedMotion = useReducedMotion()
  const onScroll = useAnimatedScrollHandler((e) => { scrollY.set(e.contentOffset.y) })
  const heroStyle = useAnimatedStyle(() => {
    const y = scrollY.get()
    if (wide) return { transform: [{ translateY: Math.min(Math.max(y, 0), Math.max(detailsHeight.get() - heroHeight, 0)) }] }
    if (reducedMotion) return {}
    if (y < 0) return { transformOrigin: 'bottom', transform: [{ scale: 1 + Math.min(-y, heroHeight) / heroHeight }] }
    return { transform: [{ translateY: y * 0.35 }] }
  }, [wide, reducedMotion, heroHeight])
  // The clock and battery sit on the picture at first, and on solid white once the sheet reaches them.
  const statusStyle = useAnimatedStyle(() => ({ opacity: scrollY.get() > (wide ? 4 : heroHeight - top - SHEET_OVERLAP) ? 1 : 0 }), [wide, heroHeight, top])

  const edge = Math.max(insets.left, insets.right) * (wide ? 0 : 1) + 10
  const overlap = wide ? 0 : SHEET_OVERLAP
  const badgeLogo = badgeLogoLink(state.badgeLogo)
  const badge = badgeLogo ? <MerchantBadge logoUri={badgeLogo} height={width < 400 ? 56 : 64} large /> : null

  const hero = (
    <Animated.View style={[styles.hero, { height: heroHeight }, wide && { width: mediaWidth }, heroStyle]}>
      <View style={[StyleSheet.absoluteFill, styles.clip, wide && styles.clipWide]}>
        <HeroMediaView state={state} name={name} width={mediaWidth} side={tileSide(width)} insetTop={top} insetBottom={overlap} />
      </View>
      <Corner at="top-start" top={top + 10} start={edge} zIndex={10}>
        <GlassBackButton size={CONTROL} label={t('settings_back')} onPress={() => goBack('/perks')} />
      </Corner>
      <Corner at="top-end" top={top + 10} end={edge} zIndex={10}>
        <View style={styles.controls}>
          <GlassShareButton size={CONTROL} offerId={offerId} />
          <GlassHeartButton size={CONTROL} saved={saved} onToggle={onToggleSaved} label={t(saved ? 'btn_remove_from_wishlist' : 'btn_add_to_wishlist')} />
        </View>
      </Corner>
      <Corner at="bottom-end" bottom={overlap + 12} end={12} zIndex={10}>
        <View style={styles.badges}>{badges}</View>
      </Corner>
      {wide && badge && <Corner at="bottom-start" bottom={16} start={16} zIndex={10}>{badge}</Corner>}
    </Animated.View>
  )

  return (
    <View style={styles.screen}>
      <Animated.ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={wide ? [styles.wideContent, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 40, paddingLeft: insets.left, paddingRight: insets.right }] : undefined}>
        {wide ? (
          <View style={styles.stage}>
            <View style={styles.split}>
              {hero}
              <View onLayout={(e) => detailsHeight.set(e.nativeEvent.layout.height)} style={styles.detailsCard}>
                {details}
                {action && <View style={styles.wideAction}>{action}</View>}
              </View>
            </View>
            <View style={styles.wideRest}>{rest}</View>
          </View>
        ) : (
          <>
            {hero}
            <View style={[styles.sheet, badge != null && styles.sheetWithBadge, { paddingBottom: endPadding, paddingLeft: paddingLeft + (width < TABLET_FROM ? 20 - (paddingLeft - insets.left) : 0), paddingRight: paddingRight + (width < TABLET_FROM ? 20 - (paddingRight - insets.right) : 0) }]}>
              {badge && <Corner at="top-start" top={width < 400 ? -36 : -44} start={20}>{badge}</Corner>}
              {details}
              {rest}
            </View>
          </>
        )}
      </Animated.ScrollView>
      {!wide && action && (
        <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom, 12), paddingLeft, paddingRight }]}>{action}</View>
      )}
      {insets.top > 0 && <Animated.View pointerEvents="none" style={[styles.statusBar, { height: insets.top }, statusStyle]} />}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  hero: { zIndex: 1, alignSelf: 'stretch' },
  clip: { overflow: 'hidden', backgroundColor: '#EEF2F7' },
  clipWide: { borderRadius: 24, borderCurve: 'continuous' },
  controls: { flexDirection: 'row', gap: 4 },
  badges: { alignItems: 'flex-end', gap: 6 },
  named: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, backgroundColor: '#F1F5F9', experimental_backgroundImage: 'linear-gradient(135deg, #F8FAFC, #E9EEF5)' },
  nameText: { fontSize: 30, lineHeight: 38, fontWeight: '800', letterSpacing: -0.5, color: colors.heading, textAlign: 'center' },
  nameTextSmall: { fontSize: 20, lineHeight: 26 },
  fillImage: { width: '100%', height: '100%' },
  centred: { alignItems: 'center', justifyContent: 'center' },
  tile: { borderRadius: 20, backgroundColor: colors.white, shadowColor: '#0F172A', shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  tileClip: { flex: 1, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden' },
  mirror: { ...StyleSheet.absoluteFill, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F7' },
  mirrorSmall: { width: '12.5%', height: '12.5%', transform: [{ scale: 8.8 }] },
  sheet: {
    zIndex: 2,
    marginTop: -SHEET_OVERLAP,
    paddingTop: 24,
    borderTopStartRadius: 24,
    borderTopEndRadius: 24,
    backgroundColor: colors.white,
  },
  sheetWithBadge: { paddingTop: 36 },
  actionBar: { paddingTop: 12, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.borderLight },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, backgroundColor: colors.white },
  wideContent: { alignItems: 'center' },
  stage: { width: '100%', maxWidth: WIDE_MAX, paddingHorizontal: WIDE_PADDING },
  split: { flexDirection: 'row', alignItems: 'flex-start', gap: WIDE_GAP },
  detailsCard: { flex: 1, minWidth: 0, padding: 28, borderRadius: 24, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white },
  wideAction: { marginTop: 24 },
  wideRest: { marginTop: 32 },
})
