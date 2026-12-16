import { Linking, StyleSheet, View } from 'react-native'
import { NOTIFICATION_POINTS } from '@shared/brand/onboardingIcons'
import type { PushRowState } from '@shared/push/pushPreference'
import AppText from '../../components/AppText'
import Button from '../../components/Button'
import Notice from '../../components/Notice'
import { useLang } from '../../i18n/LangProvider'
import { colors } from '../../theme'
import PointList from './PointList'

// The notifications card's body (web: components/auth/onboarding/NotificationsStep.tsx). "Enable" asks the system for
// permission and registers this phone; every state has a way on without it.
export default function NotificationsStep({
  state,
  busy,
  failed,
  onEnable,
  onLater,
}: {
  state: PushRowState
  busy: 'enable' | 'later' | null
  failed: boolean
  onEnable: () => void
  onLater: () => void
}) {
  const { t } = useLang()
  return (
    <View>
      <PointList points={NOTIFICATION_POINTS.map((p) => ({ icon: p.icon, label: t(p.key) }))} />
      {failed && state !== 'blocked' && <Notice message={t('notif_push_error')} />}
      {state === 'blocked' && <AppText style={styles.note}>{t('notif_push_blocked_app')}</AppText>}
      {state === 'on' && <AppText style={styles.note}>{t('onb_notif_on')}</AppText>}
      <View style={styles.actions}>
        {state === 'on' ? (
          <Button label={t('onb_continue')} onPress={onEnable} busy={busy !== null} large arrow />
        ) : state === 'hidden' || state === 'install' ? (
          <Button label={t('onb_continue')} onPress={onLater} busy={busy === 'later'} large arrow />
        ) : state === 'blocked' ? (
          <>
            <Button label={t('onb_continue')} onPress={onLater} busy={busy === 'later'} large arrow />
            <Button label={t('notif_push_open_settings')} onPress={() => void Linking.openSettings()} variant="secondary" />
          </>
        ) : (
          <>
            <Button label={t(failed ? 'onb_notif_retry' : 'onb_notif_enable')} onPress={onEnable} busy={busy === 'enable'} disabled={busy === 'later'} large />
            <Button label={t('onb_notif_later')} onPress={onLater} busy={busy === 'later'} disabled={busy === 'enable'} variant="secondary" />
          </>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  note: { marginBottom: 16, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },
  actions: { gap: 10 },
})
