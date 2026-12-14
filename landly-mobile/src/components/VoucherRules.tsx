import { StyleSheet, View } from 'react-native'
import { useRaayonitConfirmed } from '@shared/flags/raayonitDisplayStore'
import type { FulfillmentType } from '@shared/inventory/types'
import { voucherRuleKeys } from '@shared/legal/voucherRules'
import AppText from './AppText'
import { useLang } from '../i18n/LangProvider'
import { colors } from '../theme'

// The voucher type's conditions (lib/legal/voucherRules.ts), as in the Terms (web: VoucherRules.tsx).
export default function VoucherRules({ type }: { type: FulfillmentType }) {
  const { t } = useLang()
  const keys = voucherRuleKeys(type, useRaayonitConfirmed())
  return (
    <View style={styles.wrap}>
      <AppText accessibilityRole="header" style={styles.title}>{t('voucher_conditions_title')}</AppText>
      {keys.map((key) => (
        <AppText key={key} style={styles.body}>{t(key)}</AppText>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  title: { fontSize: 14, fontWeight: '700', color: colors.heading },
  body: { fontSize: 13, lineHeight: 20, color: colors.body },
})
