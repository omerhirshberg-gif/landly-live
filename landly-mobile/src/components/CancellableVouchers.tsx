import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { localizedBusinessName } from '@shared/business/businessText'
import { useVouchers } from '@shared/firebase/VouchersProvider'
import { formatPrice } from '@shared/format'
import { cancellationWindow } from '@shared/vouchers/cancellation'
import AppText from './AppText'
import DirectionalIcon from './DirectionalIcon'
import { useLang } from '../i18n/LangProvider'
import { colors, radius } from '../theme'

// In the account-deletion sheet: the passes that can still be cancelled for a refund, each opening its cancel screen.
export default function CancellableVouchers({ onOpen }: { onOpen: (voucherId: string) => void }) {
  const { t, lang } = useLang()
  const { active } = useVouchers()
  const [now] = useState(Date.now)
  const open = (active ?? []).filter((v) => cancellationWindow(v, now) !== null)
  if (open.length === 0) return null
  return (
    <View style={styles.card}>
      <AppText accessibilityRole="header" style={styles.title}>{t('del_cancellable_title')}</AppText>
      <AppText style={styles.body}>{t('del_cancellable_body')}</AppText>
      {open.map((voucher) => (
        <Pressable key={voucher.id} accessibilityRole="link" onPress={() => onOpen(voucher.id)} style={styles.row}>
          <AppText style={styles.name}>
            {localizedBusinessName(voucher, lang).text} · <AppText ltr style={styles.name}>{formatPrice(voucher.amountAgorot! / 100)}</AppText>
          </AppText>
          <DirectionalIcon name="chevronEnd" size={16} color={colors.textFaint} />
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { marginTop: 12, padding: 16, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, gap: 4 },
  title: { fontSize: 15, fontWeight: '700', color: colors.heading },
  body: { fontSize: 13, lineHeight: 19, color: colors.body },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderTopColor: colors.borderLight, marginTop: 4 },
  name: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: colors.brand },
})
