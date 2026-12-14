import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import AppText from '../../components/AppText'
import ScreenHeader from '../../components/ScreenHeader'
import TermsBody from '../../components/legal/TermsBody'
import { useLang } from '../../i18n/LangProvider'
import { colors, radius } from '../../theme'

// Terms of Service (web: /terms), in the settings stack: the same sections
// as the website (lib/legal/termsSections.ts), in the member's language and
// reading direction; email addresses keep their own order in Hebrew. Back
// (the button or the swipe) returns to Settings.
export default function TermsScreen() {
  const { t } = useLang()

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('nav_terms_link')} />
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.card}>
          <TermsBody />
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
