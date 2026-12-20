import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { canvas } from '../theme'

// The one brand surface the entry screens share (theme.ts `canvas`): the
// splash backdrop, the Sign in / Sign up screen and the app lock all draw it
// at the same size and place, so the splash fading off it, or a screen
// mounting under it, never shows a seam or a white flash. A royal-blue
// vertical gradient with a soft radial light high behind the logo. Drawn as
// SVG so iOS, Android and the web build render it identically; static and
// symmetric, so RTL needs nothing. The plain mid colour underneath shows if
// the SVG has not drawn yet.
export default memo(function BrandCanvas() {
  return (
    <View pointerEvents="none" style={styles.fill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="landlyCanvas" x1="0" y1="0" x2="0.18" y2="1">
            <Stop offset="0" stopColor={canvas.top} />
            <Stop offset="0.55" stopColor={canvas.mid} />
            <Stop offset="1" stopColor={canvas.bottom} />
          </LinearGradient>
          <RadialGradient id="landlyCanvasGlow" cx="50%" cy="10%" r="45%">
            <Stop offset="0" stopColor={canvas.glow} stopOpacity={canvas.glowOpacity} />
            <Stop offset="1" stopColor={canvas.glow} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#landlyCanvas)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#landlyCanvasGlow)" />
      </Svg>
    </View>
  )
})

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, backgroundColor: canvas.mid, overflow: 'hidden' },
})
