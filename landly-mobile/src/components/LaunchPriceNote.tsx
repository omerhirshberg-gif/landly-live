import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import AppText from './AppText'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'

// The line under the Raayonit voucher values saying today's prices are launch prices (web: components/raayonit/LaunchPriceNote.tsx).
// The info icon leads from the start edge and sits with the first line when the text wraps.
export default function LaunchPriceNote({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useLang()
  return (
    <View style={[styles.row, style]}>
      <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <LineIcon name="info" size={14} color="#64748B" strokeWidth={1.75} />
      </View>
      <AppText style={styles.text}>{t('raayonit_launch_prices_note')}</AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 6 },
  icon: { marginTop: 1 },
  text: { flexShrink: 1, fontSize: 12, lineHeight: 17, color: '#64748B' },
})
