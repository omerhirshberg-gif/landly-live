import { StyleSheet, View } from 'react-native'
import AppText from '../../components/AppText'
import Checkbox from '../../components/Checkbox'
import { useLang } from '../../i18n/LangProvider'
import { colors } from '../../theme'

// The updates card's body (web: components/auth/onboarding/UpdatesStep.tsx): the optional marketing email opt-in,
// asked on its own after Sign Up, never beside the mandatory Terms consent (Israeli Communications Law §30A). The box
// starts unticked and the card's one Continue works either way, so finishing setup never needs a tick; the choice is
// saved (source 'onboarding') only when setup finishes.
export default function UpdatesStep({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useLang()
  return (
    <View style={styles.wrap}>
      <View style={[styles.panel, checked && styles.panelChecked]}>
        <Checkbox label={t('signup_marketing_optin')} checked={checked} onChange={onChange} />
      </View>
      <AppText style={styles.note}>{t('onb_updates_note')}</AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 24 },
  // A soft surface the whole width of the card; the row inside is the checkbox, its hitSlop keeping a 44pt target.
  panel: {
    minHeight: 64,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#F8FAFC',
  },
  panelChecked: { borderColor: colors.brand, backgroundColor: colors.brandTint },
  note: { marginTop: 12, fontSize: 13, lineHeight: 18, color: colors.textMuted, textAlign: 'center' },
})
