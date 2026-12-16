import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, Pressable, StyleSheet, Switch, View } from 'react-native'
import type { User } from 'firebase/auth'
import { fetchPushEnabled } from '@shared/push/pushClient'
import { pushRowState, type PushPermission } from '@shared/push/pushPreference'
import { useLang } from '../i18n/LangProvider'
import { API_BASE_URL } from '../lib/env'
import { readNotificationPermission } from '../lib/push/notificationPermission'
import { disablePush, enablePush, isPushRegistered } from '../lib/push/pushDevice'
import { colors } from '../theme'
import AppText from './AppText'
import LineIcon from './LineIcon'

// The push switch on Settings > Notifications (web: components/settings/PushToggle.tsx), for this phone only. Hidden
// while the deployment has push off. Nothing is asked until the member taps it.
export default function PushToggle({ user }: { user: User }) {
  const { t, lang } = useLang()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [permission, setPermission] = useState<PushPermission>('unsupported')
  const [registered, setRegistered] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    let live = true
    const read = async () => {
      const [p, r] = await Promise.all([readNotificationPermission(), isPushRegistered(user.uid)])
      if (!live) return
      setPermission(p)
      setRegistered(r)
    }
    void read()
    void fetchPushEnabled(API_BASE_URL).then((value) => live && setEnabled(value))
    // Read again on return: the member may have changed it in the phone's Settings meanwhile.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read()
    })
    return () => {
      live = false
      sub.remove()
    }
  }, [user.uid])

  const state = pushRowState({ enabled, support: 'supported', permission, registered })
  if (state === 'hidden' || state === 'install') return null
  const on = state === 'on'
  const disabled = saving || state === 'blocked'

  const toggle = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      if (on) {
        if (await disablePush(user)) setRegistered(false)
        else setFailed(true)
      } else {
        const result = await enablePush(user, lang, t)
        setPermission(await readNotificationPermission())
        setRegistered(result === 'on')
        setFailed(result === 'error')
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <View>
      <Pressable
        accessible
        accessibilityRole="switch"
        accessibilityState={{ checked: on, disabled }}
        accessibilityLabel={`${t('notif_push_title')}. ${t('notif_push_sub')}`}
        disabled={disabled}
        onPress={() => void toggle()}
        style={[styles.row, state === 'blocked' && styles.dim]}
      >
        <View style={styles.iconBox}>
          <LineIcon name="bell" color={colors.brand} />
        </View>
        <View style={styles.text}>
          <AppText style={styles.title}>{t('notif_push_title')}</AppText>
          <AppText style={styles.sub}>{t('notif_push_sub')}</AppText>
        </View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch value={on} disabled={disabled} trackColor={{ true: colors.brand }} />
        </View>
      </Pressable>
      {state === 'blocked' && (
        <View style={styles.notice}>
          <AppText style={styles.noticeText}>{t('notif_push_blocked_app')}</AppText>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={styles.link}>
            <AppText style={styles.linkText}>{t('notif_push_open_settings')}</AppText>
          </Pressable>
        </View>
      )}
      {failed && <AppText accessibilityRole="alert" style={styles.error}>{t('notif_push_error')}</AppText>}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  dim: { opacity: 0.6 },
  iconBox: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '600', color: colors.heading },
  sub: { fontSize: 13, lineHeight: 18, color: colors.textMuted, marginTop: 2 },
  notice: { paddingHorizontal: 16, paddingBottom: 4 },
  noticeText: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '700', color: colors.brand },
  error: { fontSize: 13, fontWeight: '600', color: colors.danger, paddingHorizontal: 16, paddingBottom: 12 },
})
