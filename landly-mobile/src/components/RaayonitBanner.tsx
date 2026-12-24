import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { BANNER_INTERVAL_MS, BANNER_SLIDES, bannerTrack, forwardPosition, realIndexAt, trackPosition, wrapPosition } from '@shared/home/raayonitBanner'
import { RAAYONIT_HUB } from '@shared/offers/offerRoutes'
import AppText from './AppText'
import Image from './SafeImage'
import LineIcon from './LineIcon'
import DirectionalIcon from './DirectionalIcon'
import { useLang } from '../i18n/LangProvider'
import { useLayout } from '../lib/useLayout'
import { colors } from '../theme'

// Home's entry to the Raayonit Card tab (web: components/perks/RaayonitBanner.tsx): a wide rounded carousel of benefit-led photo slides, each one opening
// the tab. It pages by swipe, dots and the auto-advance (every few seconds; off while paused with the 44px button, while the finger is down, and always
// under Reduce Motion, while Home is not the screen in front and while the app is in the background). The row always runs left to right (a scroll offset
// is not mirrored the same way on every platform); each slide's text follows the language.
//
// It loops forward without ever rewinding: the track is [last, ...slides, first] (lib/home/raayonitBanner.ts), so the last slide slides on to the first
// slide's clone (and a swipe back from the first slide on to the last slide's clone), then the row jumps to the real slide, unanimated, once it is at rest.
// The dots follow the real slide, so the jump never moves them.
const GAP = 10
const TRACK = bannerTrack(BANNER_SLIDES)
// How long an animated page takes to settle; the jump off a clone also runs then, for a platform that sends no final scroll event.
const SETTLE_FALLBACK_MS = 650
// Metro resolves require() only from literal paths, so the three photos are listed one by one.
const PHOTOS = {
  dining: require('../../assets/raayonit-banner/dining.webp'),
  spa: require('../../assets/raayonit-banner/spa.webp'),
  shopping: require('../../assets/raayonit-banner/shopping.webp'),
} as const

export default memo(function RaayonitBanner() {
  const { t, isRtl } = useLang()
  const router = useRouter()
  const { rowWidth } = useLayout()
  const ref = useRef<ScrollView>(null)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [touching, setTouching] = useState(false)
  const [reduce, setReduce] = useState(false)
  const [focused, setFocused] = useState(true)
  const [active, setActive] = useState(AppState.currentState === 'active')
  const total = BANNER_SLIDES.length
  // The width the screen's content spans (side padding off), so a slide fits exactly and never runs under the edge.
  const slideWidth = Math.max(240, rowWidth)
  const step = slideWidth + GAP
  // Read by the scroll handlers, which must see the latest values between renders.
  const offset = useRef(trackPosition(0) * step)
  const touchingRef = useRef(false)
  const indexRef = useRef(0)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The slot a tap or the timer is paging to: until it lands (or a finger takes over) the dot already shows its slide, and the scroll events of the
  // animation in between don't move it back and forth.
  const target = useRef<number | null>(null)

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce)
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    return () => sub.remove()
  }, [])

  // The timer only runs while Home is in front and the app is open.
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, [])
  )
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => sub.remove()
  }, [])
  useEffect(() => () => clearTimeout(settleTimer.current), [])

  const showReal = useCallback((real: number) => {
    indexRef.current = real
    setIndex(real)
  }, [])

  // At rest on a clone: jump to the real slide it copies, unanimated. Never while a finger is on the row.
  const settle = useCallback(() => {
    clearTimeout(settleTimer.current)
    target.current = null
    if (touchingRef.current) return
    const at = offset.current / step
    if (Math.abs(at - Math.round(at)) > 0.02) return
    const real = wrapPosition(at, total)
    if (real === null) return
    offset.current = real * step
    ref.current?.scrollTo({ x: real * step, animated: false })
    showReal(realIndexAt(real, total))
  }, [step, total, showReal])

  /** Pages to a track slot: animated unless Reduce Motion is on, the dot moving at once to the real slide it shows. */
  const goToPosition = useCallback(
    (position: number) => {
      const animated = !reduce
      target.current = animated ? position : null
      ref.current?.scrollTo({ x: position * step, animated })
      showReal(realIndexAt(position, total))
      if (!animated) {
        offset.current = position * step
        settle()
        return
      }
      clearTimeout(settleTimer.current)
      settleTimer.current = setTimeout(() => {
        offset.current = position * step
        settle()
      }, SETTLE_FALLBACK_MS)
    },
    [reduce, step, total, showReal, settle]
  )
  const goTo = useCallback((real: number) => goToPosition(trackPosition(real)), [goToPosition])

  useEffect(() => {
    if (paused || touching || reduce || !focused || !active) return
    const id = setTimeout(() => goToPosition(forwardPosition(indexRef.current)), BANNER_INTERVAL_MS)
    return () => clearTimeout(id)
  }, [index, paused, touching, reduce, focused, active, goToPosition])

  // A new width (rotation, a split screen) keeps the slide on screen; the first layout puts the first real slide there.
  useEffect(() => {
    offset.current = trackPosition(indexRef.current) * step
    ref.current?.scrollTo({ x: offset.current, animated: false })
  }, [step])

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.x
    if (target.current !== null && Math.abs(offset.current / step - target.current) < 0.02) target.current = null
    const real = realIndexAt(offset.current / step, total)
    if (target.current === null && real !== indexRef.current) showReal(real)
    // A clone is the row's very end, so the offset only lands exactly on one once the page has come to rest there.
    const at = offset.current / step
    if (!touchingRef.current && Math.abs(at - Math.round(at)) < 0.02 && wrapPosition(at, total) !== null) settle()
  }
  const label = (i: number) => t('chains_banner_go').replace('{n}', String(i + 1)).replace('{total}', String(total))

  return (
    <View style={styles.wrap} accessibilityLabel={t('chains_banner_label')}>
      <ScrollView
        ref={ref}
        horizontal
        pagingEnabled={false}
        showsVerticalScrollIndicator={false}
        snapToInterval={step}
        decelerationRate="fast"
        disableIntervalMomentum
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => {
          clearTimeout(settleTimer.current)
          target.current = null
          touchingRef.current = true
          setTouching(true)
        }}
        onScrollEndDrag={() => {
          touchingRef.current = false
          setTouching(false)
          clearTimeout(settleTimer.current)
          settleTimer.current = setTimeout(settle, SETTLE_FALLBACK_MS)
        }}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(e) => {
          offset.current = e.nativeEvent.contentOffset.x
          settle()
        }}
        contentOffset={{ x: trackPosition(0) * step, y: 0 }}
        contentContainerStyle={[styles.row, { gap: GAP }]}
        style={{ direction: 'ltr' }}
      >
        {TRACK.map(({ slide, real, clone }, i) => (
          <Pressable
            key={`${slide.key}-${i}`}
            accessibilityRole="link"
            accessibilityLabel={`${t(slide.key)}. ${t('chains_live_cta')}`}
            accessibilityHint={label(real)}
            // A clone is only ever on screen for the moment before the jump: screen readers and keyboards skip it.
            accessibilityElementsHidden={clone}
            importantForAccessibility={clone ? 'no-hide-descendants' : 'auto'}
            focusable={!clone}
            onPress={() => router.push(RAAYONIT_HUB)}
            style={[styles.slide, { width: slideWidth, direction: isRtl ? 'rtl' : 'ltr' }]}
          >
            <Image source={PHOTOS[slide.photo]} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory" accessibilityIgnoresInvertColors />
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
                <Defs>
                  <LinearGradient id={`bannerScrim-${slide.photo}-${i}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor="#020617" stopOpacity={0.12} />
                    <Stop offset="0.3" stopColor="#020617" stopOpacity={0.42} />
                    <Stop offset="1" stopColor="#020617" stopOpacity={0.86} />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#bannerScrim-${slide.photo}-${i})`} />
              </Svg>
            </View>
            <View style={styles.copy}>
              <AppText style={styles.title}>{t(slide.key)}</AppText>
              <View style={styles.cta}>
                <AppText numberOfLines={1} style={styles.ctaText}>{t('chains_live_cta')}</AppText>
                <DirectionalIcon name="chevronEnd" size={16} color="#FFFFFF" strokeWidth={2} />
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.controls}>
        <View style={styles.dots}>
          {BANNER_SLIDES.map((s, i) => (
            <Pressable key={s.key} accessibilityRole="button" accessibilityLabel={label(i)} accessibilityState={{ selected: i === index }} onPress={() => goTo(i)} hitSlop={{ top: 12, bottom: 12 }} style={styles.dotHit}>
              <View style={[styles.dot, i === index && styles.dotOn]} />
            </Pressable>
          ))}
        </View>
        {!reduce && (
          <Pressable accessibilityRole="button" accessibilityLabel={paused ? t('chains_banner_play') : t('chains_banner_pause')} accessibilityState={{ selected: paused }} onPress={() => setPaused((p) => !p)} style={styles.pause}>
            <LineIcon name={paused ? 'play' : 'pause'} size={18} color="#FFFFFF" strokeWidth={2} />
          </Pressable>
        )}
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: { marginTop: 16 },
  row: { paddingBottom: 2 },
  slide: { height: 184, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(226,232,240,0.9)', backgroundColor: colors.brandTint, justifyContent: 'flex-end' },
  copy: { padding: 18, paddingBottom: 46, gap: 4, alignItems: 'flex-start' },
  title: { fontSize: 21, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, color: '#FFFFFF', textShadowColor: 'rgba(2,6,23,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ctaText: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: '#FFFFFF', textShadowColor: 'rgba(2,6,23,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  controls: { direction: 'ltr', flexDirection: 'row', position: 'absolute', start: 12, end: 12, bottom: 4, alignItems: 'center', justifyContent: 'space-between' },
  dots: { flexDirection: 'row', alignItems: 'center' },
  dotHit: { width: 26, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.6)' },
  dotOn: { width: 24, backgroundColor: '#FFFFFF' },
  pause: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
