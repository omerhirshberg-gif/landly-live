import { useRef } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import AppText from '../../components/AppText'
import ScreenHeader from '../../components/ScreenHeader'
import TermsBody from '../../components/legal/TermsBody'
import { useLang } from '../../i18n/LangProvider'
import { colors, radius } from '../../theme'

// Terms of Service (web: /terms), in the settings stack: the same sections
// as the website (lib/legal/termsSections.ts), in the member's language and
// reading direction; email addresses keep their own order in Hebrew. Back
// (the button or the swipe) returns to Settings. `?section=cancellation` (the
// Settings "Cancel a purchase" row) opens at Cancellation and Refunds.
const SECTIONS: Record<string, string> = { cancellation: 'terms_h2' }

export default function TermsScreen() {
  const { t } = useLang()
  const { section } = useLocalSearchParams<{ section?: string }>()
  const heading = section ? SECTIONS[section] : undefined
  const scroll = useRef<ScrollView>(null)
  // The card and the section report their positions in either order; jump once both are known.
  const position = useRef<{ card?: number; section?: number; done?: boolean }>({})
  const jump = () => {
    const p = position.current
    if (p.done || p.card === undefined || p.section === undefined) return
    p.done = true
    const y = p.card + styles.card.borderWidth + styles.card.padding + p.section - 12
    requestAnimationFrame(() => scroll.current?.scrollTo({ y, animated: false }))
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('nav_terms_link')} />
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <View
          style={styles.card}
          onLayout={heading ? (e) => {
            position.current.card = e.nativeEvent.layout.y
            jump()
          } : undefined}
        >
          <TermsBody
            onSectionLayout={heading ? (key, y) => {
              if (key !== heading) return
              position.current.section = y
              jump()
            } : undefined}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  // A centred column no wider than 640pt, so an unfolded foldable or a tablet
  // shows a settings page rather than rows stretched edge to edge.
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 20 },
})
