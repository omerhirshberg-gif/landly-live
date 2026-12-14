import { useRef } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Notice from '../../components/Notice'
import ScreenHeader from '../../components/ScreenHeader'
import PrivacyBody from '../../components/legal/PrivacyBody'
import { useLang } from '../../i18n/LangProvider'
import { colors, radius } from '../../theme'

// Privacy Policy (web: /privacy), in the settings stack, rendered from the
// shared policy text (lib/legal/privacyPolicyContent.ts, checked word for
// word against the website's) in the member's language and reading
// direction. English is the governing version, so other languages get a note
// above the card saying so. In Hebrew, addresses, numbers, URLs and code are
// wrapped in Unicode isolates so they keep their left-to-right order. The
// contents list and the in-text section links scroll to that section; web
// links and the email address open outside the app. Back (the button or the
// swipe) returns to Settings.
export default function PrivacyScreen() {
  const { t, lang } = useLang()
  const scrollRef = useRef<ScrollView>(null)
  // Where the card starts in the scroll content (below the language note, when shown).
  const cardY = useRef(0)

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('nav_privacy_link')} />
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} ref={scrollRef} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        {lang !== 'en' && (
          <View style={styles.notice}>
            <Notice message={t('legal_translation_notice')} tone="info" />
          </View>
        )}

        <View style={styles.card} onLayout={(e) => (cardY.current = e.nativeEvent.layout.y)}>
          <PrivacyBody onJump={(y) => scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current + CARD_INSET + y - 12), animated: true })} />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const CARD_INSET = 1 + 20 // the card's border and padding
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  // A centred column no wider than 640pt, so an unfolded foldable or a tablet
  // shows a settings page rather than rows stretched edge to edge.
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
  notice: { marginBottom: 12 },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 20 },
})
