import { useState } from 'react'
import { Pressable, StyleSheet, Switch, View } from 'react-native'
import type { User } from 'firebase/auth'
import { requestMarketingPreference } from '@shared/account/marketingPreferenceClient'
import { invalidateMemberProfile } from '@shared/firebase/useMemberProfile'
import { useLang } from '../i18n/LangProvider'
import { API_BASE_URL } from '../lib/env'
import { colors } from '../theme'
import AppText from './AppText'
import LineIcon from './LineIcon'

// The marketing email switch on Settings > Notifications (web: components/settings/MarketingToggle.tsx). The server records the choice
// and its time (app/api/account/marketing). The whole row is the switch for VoiceOver and TalkBack.
export default function MarketingToggle({ user, optIn }: { user: User; optIn: boolean | null }) {
  const { t } = useLang()
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const on = chosen ?? optIn ?? false
  const disabled = saving || optIn === null

  const toggle = async () => {
    const next = !on
    setSaving(true)
    setFailed(false)
    setChosen(next)
    const saved = await requestMarketingPreference(() => user.getIdToken(), next, API_BASE_URL)
    if (saved) invalidateMemberProfile(user.uid)
    else {
      setChosen(!next)
      setFailed(true)
    }
    setSaving(false)
  }

  return (
    <>
      <Pressable
        accessible
        accessibilityRole="switch"
        accessibilityState={{ checked: on, disabled }}
        accessibilityLabel={`${t('settings_marketing_title')}. ${t('settings_marketing_sub')}`}
        disabled={disabled}
        onPress={() => void toggle()}
        style={styles.row}
      >
        <View style={styles.iconBox}>
          <LineIcon name="mail" color={colors.brand} />
        </View>
        <View style={styles.text}>
          <AppText style={styles.title}>{t('settings_marketing_title')}</AppText>
          <AppText style={styles.sub}>{t('settings_marketing_sub')}</AppText>
        </View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch value={on} disabled={disabled} trackColor={{ true: colors.brand }} />
        </View>
      </Pressable>
      {failed && <AppText accessibilityRole="alert" style={styles.error}>{t('settings_marketing_error')}</AppText>}
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  iconBox: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '600', color: colors.heading },
  sub: { fontSize: 13, lineHeight: 18, color: colors.textMuted, marginTop: 2 },
  error: { fontSize: 13, fontWeight: '600', color: colors.danger, paddingHorizontal: 16, paddingBottom: 12 },
})
