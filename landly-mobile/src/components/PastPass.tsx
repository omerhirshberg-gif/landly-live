import { Pressable, StyleSheet, View } from 'react-native'
import { localizedBusinessName } from '@shared/business/businessText'
import type { VoucherDocument } from '@shared/firebase/vouchers'
import { formatNumericDate } from '@shared/format'
import { localizeText } from '@shared/i18n/contentTranslation'
import { superTavHeadline } from '@shared/offers/superTav'
import { voucherDisplayState } from '@shared/vouchers/status'
import { purchaseMeta } from '@shared/vouchers/purchaseMeta'
import AppText from './AppText'
import ContentText from './ContentText'
import VoucherStatusBadge from './VoucherStatusBadge'
import VoucherThumb from './VoucherThumb'
import { useLang } from '../i18n/LangProvider'
import { openVoucher } from '../lib/openVoucher'
import { colors, radius } from '../theme'

// An expired, cancelled or refunded pass in My Pass → Past: what it was, why it can't be used, and its expiry date.
export default function PastPass({ voucher, now }: { voucher: VoucherDocument & { id: string }; now: number }) {
  const { t, lang } = useLang()
  const title = localizeText(voucher.offerTitle, voucher.translations, lang, 'title')
  const name = localizedBusinessName(voucher, lang)
  const headline = superTavHeadline(voucher, t('super_tav_headline'))
  const meta = purchaseMeta(voucher, lang)
  return (
    <Pressable accessibilityRole="button" onPress={() => openVoucher(voucher)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <VoucherThumb voucher={voucher} muted />
      <View style={styles.text}>
        <VoucherStatusBadge state={voucherDisplayState(voucher, now)} />
        <AppText style={styles.business}>{headline || name.text}</AppText>
        {headline ? (
          <AppText style={styles.title}>{name.text}</AppText>
        ) : (
          <ContentText contentLang={title.lang} style={styles.title}>{title.text}</ContentText>
        )}
        {voucher.expiresAt && (
          <AppText style={styles.date}>
            {t('voucher_expiry_date').split('{date}').map((part, i) => (i === 0 ? part : [<AppText key="d" ltr style={styles.date}>{formatNumericDate(voucher.expiresAt!)}</AppText>, part]))}
          </AppText>
        )}
        {!!meta && <AppText style={styles.meta}>{meta}</AppText>}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  meta: { fontSize: 12, lineHeight: 16, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, marginBottom: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.borderLight, backgroundColor: colors.white },
  pressed: { backgroundColor: colors.background },
  text: { flex: 1, minWidth: 0, gap: 4 },
  business: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.text },
  title: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
  date: { fontSize: 13, color: colors.textMuted },
})
