import { StyleSheet, View } from 'react-native'
import type { VoucherDisplayState } from '@shared/vouchers/status'
import type { TranslationKey } from '@shared/i18n/translations'
import AppText from './AppText'
import { useLang } from '../i18n/LangProvider'
import { colors, radius } from '../theme'

export const VOUCHER_STATE_KEYS: Record<VoucherDisplayState, TranslationKey> = {
  active: 'voucher_status_active',
  redeemed: 'voucher_status_redeemed',
  cancelled: 'voucher_status_cancelled',
  refunded: 'voucher_status_refunded',
  expired: 'voucher_status_expired',
}

// A voucher's state in words, never colour alone.
export default function VoucherStatusBadge({ state, centered }: { state: VoucherDisplayState; centered?: boolean }) {
  const { t } = useLang()
  return (
    <View style={[styles.badge, state === 'expired' && styles.expired, centered && styles.centered]}>
      <AppText style={[styles.text, state === 'expired' && styles.expiredText]}>{t(VOUCHER_STATE_KEYS[state])}</AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', backgroundColor: colors.borderLight, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3 },
  centered: { alignSelf: 'center' },
  expired: { backgroundColor: colors.dangerBg },
  text: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.textStrong },
  expiredText: { color: colors.danger },
})
