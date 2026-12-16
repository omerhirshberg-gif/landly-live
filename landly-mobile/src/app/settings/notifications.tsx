import { ScrollView, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '@shared/firebase/useAuth'
import { useMemberProfile } from '@shared/firebase/useMemberProfile'
import MarketingToggle from '../../components/MarketingToggle'
import ScreenHeader from '../../components/ScreenHeader'
import { SettingsGroup } from '../../components/SettingsRow'
import { useLang } from '../../i18n/LangProvider'
import { colors } from '../../theme'

// Notifications (web: app/settings/notifications/page.tsx). Marketing emails
// only for now: the app has no push in v1, so the website's push switch joins
// this card together with native push delivery.
export default function NotificationsScreen() {
  const { t } = useLang()
  const { user } = useAuth()
  const { profile } = useMemberProfile(user)

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('notif_title')} />
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        {user && (
          <SettingsGroup>
            <MarketingToggle key={user.uid} user={user} optIn={profile ? profile.marketingOptIn : null} />
          </SettingsGroup>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
})
