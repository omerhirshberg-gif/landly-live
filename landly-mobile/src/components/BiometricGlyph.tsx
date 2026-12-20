import { useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg'
import type { BiometricKind } from '../auth/biometricLock'
import LineIcon from './LineIcon'
import { impact } from '../lib/haptics'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

const TILE = 96
const GLYPH = 48
const INNER_RING = 132
const OUTER_RING = 172
const GLOW = 340
const GLOW_HIGH = 240
const PULSE_MS = 1400
/** One breath: out to BREATH_SCALE and back over 2.4s. */
const BREATH_MS = 1200
const BREATH_SCALE = 1.05
/** The glow while the prompt is open: 12% -> 14% (opacity 12/14 -> 1), swelling slightly. */
const GLOW_REST = 12 / 14
const LIT_MS = 300

// The lock screen's hero: the device's biometric glyph (Face ID / face
// unlock, or Touch ID / fingerprint) at 48pt on a 96pt tile lit from the
// centre, inside two faint concentric rings, over its own soft brand light.
// At rest the outer ring breathes gently; while the system prompt is open
// the light brightens and swells and a ring pulses out from the tile, so the
// screen shows it's waiting on the member. All on the UI thread; reduced
// motion keeps it still. Tapping the tile (a light haptic) asks, like the
// Unlock button; nothing here asks on its own.
export default function BiometricGlyph({
  kind,
  pulsing,
  breathing = true,
  tone = 'brand',
  onPress,
  label,
}: {
  kind: BiometricKind
  /** 'onDark': the app lock's blue band, a translucent frosted-white hub with white rings and glyph. */
  tone?: 'brand' | 'onDark'
  pulsing: boolean
  /** The outer ring's slow breath; held still while the app's screens mount under the lock. */
  breathing?: boolean
  onPress: () => void
  label: string
}) {
  const reduced = useReducedMotion()
  const progress = useSharedValue(0)
  const breath = useSharedValue(0)
  const lit = useSharedValue(0)

  useEffect(() => {
    if (pulsing && !reduced) {
      progress.set(0)
      progress.set(withRepeat(withTiming(1, { duration: PULSE_MS, easing: Easing.out(Easing.quad) }), -1, false))
    } else {
      cancelAnimation(progress)
      progress.set(withTiming(0, { duration: 150 }))
    }
  }, [pulsing, reduced, progress])

  useEffect(() => {
    if (!pulsing && !reduced && breathing) {
      breath.set(withRepeat(withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.sin) }), -1, true))
    } else {
      cancelAnimation(breath)
      breath.set(withTiming(0, { duration: 200 }))
    }
  }, [pulsing, reduced, breathing, breath])

  useEffect(() => {
    lit.set(withTiming(pulsing ? 1 : 0, { duration: reduced ? 0 : LIT_MS, easing: Easing.out(Easing.quad) }))
  }, [pulsing, reduced, lit])

  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - progress.get()),
    transform: [{ scale: 1 + 0.35 * progress.get() }],
  }))
  const breathStyle = useAnimatedStyle(() => ({
    opacity: 1 - 0.35 * breath.get(),
    transform: [{ scale: 1 + (BREATH_SCALE - 1) * breath.get() }],
  }))
  const glowStyle = useAnimatedStyle(() => ({
    opacity: GLOW_REST + (1 - GLOW_REST) * lit.get(),
    transform: [{ scale: 1 + 0.08 * lit.get() }],
  }))

  const face = kind === 'faceId' || kind === 'face'
  const dark = tone === 'onDark'
  const light = dark ? { color: '#FFFFFF', main: 0.16, high: 0.1 } : { color: '#0038b8', main: 0.14, high: 0.093 }

  return (
    <View style={styles.wrap}>
      <Animated.View pointerEvents="none" style={[styles.glow, glowStyle]}>
        <Svg width={GLOW} height={GLOW} style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id="landlyHubGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={light.color} stopOpacity={light.main} />
              <Stop offset="1" stopColor={light.color} stopOpacity={0} />
            </RadialGradient>
            {/* 8% at rest, a little above centre. */}
            <RadialGradient id="landlyHubGlowHigh" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={dark ? '#FFFFFF' : '#0066ff'} stopOpacity={light.high} />
              <Stop offset="1" stopColor={dark ? '#FFFFFF' : '#0066ff'} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={GLOW} height={GLOW} fill="url(#landlyHubGlow)" />
          <Rect x={(GLOW - GLOW_HIGH) / 2} y={(GLOW - GLOW_HIGH) / 2 - 16} width={GLOW_HIGH} height={GLOW_HIGH} fill="url(#landlyHubGlowHigh)" />
        </Svg>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.outerRing, dark && styles.outerRingDark, breathStyle]} />
      <View pointerEvents="none" style={[styles.innerRing, dark && styles.innerRingDark]} />
      <Animated.View pointerEvents="none" style={[styles.ring, dark && styles.ringDark, ringStyle]} />
      <Pressable
        onPress={() => {
          impact()
          onPress()
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={8}
        style={({ pressed }) => [styles.tile, dark && styles.tileDark, pressed && styles.tilePressed]}
      >
        {!dark && (
        <Svg width={TILE} height={TILE} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <RadialGradient id="landlyGlyphLight" cx="50%" cy="42%" r="58%">
              <Stop offset="0" stopColor="#f2f7ff" />
              <Stop offset="1" stopColor="#d6e6fd" />
            </RadialGradient>
          </Defs>
          <Rect width={TILE} height={TILE} fill="url(#landlyGlyphLight)" />
        </Svg>
        )}
        <LineIcon name={face ? 'faceId' : 'fingerprint'} size={GLYPH} color={dark ? '#FFFFFF' : colors.brand} strokeWidth={1.5} />
      </Pressable>
    </View>
  )
}

const ring = (size: number) => ({ position: 'absolute' as const, width: size, height: size, borderRadius: size / 2 })

const styles = StyleSheet.create({
  wrap: { width: OUTER_RING, height: OUTER_RING, alignItems: 'center', justifyContent: 'center' },
  // Centred on the hub, spilling past it (layout stays the rings' size).
  glow: { position: 'absolute', width: GLOW, height: GLOW, left: (OUTER_RING - GLOW) / 2, top: (OUTER_RING - GLOW) / 2 },
  outerRing: { ...ring(OUTER_RING), borderWidth: 1, borderColor: 'rgba(0, 56, 184, 0.06)', backgroundColor: 'rgba(0, 56, 184, 0.02)' },
  innerRing: { ...ring(INNER_RING), borderWidth: 1, borderColor: 'rgba(0, 56, 184, 0.12)', backgroundColor: 'rgba(0, 56, 184, 0.03)' },
  ring: { ...ring(TILE), borderWidth: 2, borderColor: colors.brand },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: TILE / 2,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0, 56, 184, 0.10)',
    backgroundColor: colors.brandLight,
    alignItems: 'center',
    justifyContent: 'center',
    ...webOnly({ cursor: 'pointer' }),
  },
  tilePressed: { opacity: 0.85, transform: [{ scale: 0.96 }] },
  // On the blue band: frosted white, hairline rings (no blur filter in React Native; translucency reads as frost on the gradient).
  tileDark: { backgroundColor: 'rgba(255, 255, 255, 0.14)', borderColor: 'rgba(255, 255, 255, 0.28)' },
  outerRingDark: { borderColor: 'rgba(255, 255, 255, 0.10)', backgroundColor: 'rgba(255, 255, 255, 0.03)' },
  innerRingDark: { borderColor: 'rgba(255, 255, 255, 0.18)', backgroundColor: 'rgba(255, 255, 255, 0.05)' },
  ringDark: { borderColor: '#FFFFFF' },
})
