import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, Pressable, StyleSheet, Switch, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import type { User } from 'firebase/auth'
import { pushControlState } from '@shared/push/pushPreference'
import { usePushRowVisit } from '@shared/push/usePushRowVisit'
import { useLang } from '../i18n/LangProvider'
import { disablePush, enablePush } from '../lib/push/pushDevice'
import { refreshPushDeviceFacts, usePushRowFacts, warmPushSnapshot } from '../lib/push/pushSnapshot'
import { colors } from '../theme'
import AppText from './AppText'
import LineIcon from './LineIcon'

// The push switch on Settings > Notifications (web: components/settings/PushToggle.tsx), for this phone only. The row
// is drawn from the first frame and keeps its height for the visit (usePushRowVisit); it is absent only where push is
// known to be off. Nothing is asked until the member taps it.
export default function PushToggle({ user }: { user: User }) {
  const { t, lang } = useLang()
  const reduced = useReducedMotion()
  const facts = usePushRowFacts(user.uid)
  const { layout, collapsing, relayout } = usePushRowVisit(facts)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [gone, setGone] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    warmPushSnapshot(user.uid)
    // Read again on return: the member may have changed it in the phone's Settings meanwhile.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPushDeviceFacts(user.uid).then(relayout)
    })
    return () => sub.remove()
  }, [user.uid, relayout])

  const state = pushControlState(facts, layout)
  const checking = state === 'checking'
  const on = state === 'on'
  const disabled = saving || checking || state === 'blocked'

  const ready = useSharedValue(checking ? 0 : 1)
  useEffect(() => {
    ready.value = withTiming(checking ? 0 : 1, { duration: reduced ? 0 : 150 })
  }, [checking, reduced, ready])
  const switchStyle = useAnimatedStyle(() => ({ opacity: ready.value }))
  const trackStyle = useAnimatedStyle(() => ({ opacity: 1 - ready.value }))

  const height = useSharedValue(0)
  const open = useSharedValue(1)
  useEffect(() => {
    if (!collapsing) return
    open.value = withTiming(0, { duration: reduced ? 0 : 200, easing: Easing.out(Easing.cubic) })
    const timer = setTimeout(() => setGone(true), reduced ? 0 : 220)
    return () => clearTimeout(timer)
  }, [collapsing, reduced, open])
  const collapseStyle = useAnimatedStyle(() => (collapsing ? { height: height.value * open.value, opacity: open.value, overflow: 'hidden' as const } : {}))

  if (layout === 'none' || gone) return null

  const toggle = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      if (on) {
        if (!(await disablePush(user))) setFailed(true)
      } else {
        const result = await enablePush(user, lang, t)
        await refreshPushDeviceFacts(user.uid)
        relayout()
        setFailed(result === 'error')
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <Animated.View style={collapseStyle} pointerEvents={collapsing ? 'none' : 'auto'}>
      <View
        onLayout={(event) => {
          if (!collapsing) height.value = event.nativeEvent.layout.height
        }}
      >
      <Pressable
        accessible
        accessibilityRole="switch"
        accessibilityState={{ checked: on, disabled, busy: checking }}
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
          {/* While checking, the real switch stays in the layout at opacity 0, so the placeholder is exactly its size. */}
          <Animated.View style={switchStyle}>
            <Switch value={on} disabled={disabled} trackColor={{ true: colors.brand }} />
          </Animated.View>
          <Animated.View style={[styles.placeholder, trackStyle]} />
        </View>
      </Pressable>
      {layout === 'blocked' && (
        <View style={styles.notice}>
          <AppText style={styles.noticeText}>{t('notif_push_blocked_app')}</AppText>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={styles.link}>
            <AppText style={styles.linkText}>{t('notif_push_open_settings')}</AppText>
          </Pressable>
        </View>
      )}
      {failed && <AppText accessibilityRole="alert" style={styles.error}>{t('notif_push_error')}</AppText>}
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  dim: { opacity: 0.6 },
  placeholder: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, borderRadius: 999, backgroundColor: colors.borderLight },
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
