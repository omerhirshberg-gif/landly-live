import { type ReactNode, useCallback, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'
import { SafeAreaView } from 'react-native-safe-area-context'
import AppText from './AppText'
import Button from './Button'
import { fatalStore } from '../lib/fatalError'
import { useLang } from '../i18n/LangProvider'
import { colors, radius } from '../theme'

// Sits inside the language provider at the root. Normally invisible: it renders its children. After a fatal JavaScript error caught by
// the global handler (lib/fatalError.ts) it shows the same calm card as RouteErrorBoundary instead, so the app stays open where it
// would otherwise be ended by expo-updates' ErrorRecovery. "Try again" reloads the JavaScript (the bundle starts over, as on a cold
// start) and, where that is not possible (Expo Go, web), just clears the error. Builds on the production Firebase project never
// show the technical detail; development and TestFlight builds do, so a tester's screenshot says what failed.
const showDetail = () => (Constants.expoConfig?.extra?.firebase as { projectId?: string } | undefined)?.projectId !== 'landly-be752'

export default function FatalErrorGate({ children }: { children: ReactNode }) {
  const { t } = useLang()
  const fatal = useSyncExternalStore(fatalStore.subscribe, fatalStore.get, fatalStore.get)
  const retry = useCallback(() => {
    fatalStore.clear()
    Updates.reloadAsync().catch(() => undefined)
  }, [])
  if (!fatal) return <>{children}</>
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.card} accessibilityRole="alert">
        <AppText style={styles.title}>{t('err_title')}</AppText>
        <AppText style={styles.body}>{t('err_body')}</AppText>
        {showDetail() && (
          <AppText ltr selectable numberOfLines={12} style={styles.detail}>{`${fatal.name}: ${fatal.message}\n${fatal.stack}`}</AppText>
        )}
        <View style={styles.action}>
          <Button label={t('err_retry')} onPress={retry} large />
        </View>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background, justifyContent: 'center', paddingHorizontal: 24 },
  card: { backgroundColor: '#ffffff', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 24, gap: 8 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  body: { fontSize: 15, color: colors.textMuted, lineHeight: 22 },
  detail: { marginTop: 8, fontSize: 11, lineHeight: 15, color: colors.textMuted },
  action: { marginTop: 16 },
})
