import { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { localizedBusinessName } from '@shared/business/businessText'
import { useAuth } from '@shared/firebase/useAuth'
import { subscribeToVoucher, type VoucherDocument } from '@shared/firebase/vouchers'
import { formatNumericDate, formatPrice } from '@shared/format'
import { localizeText } from '@shared/i18n/contentTranslation'
import { isPooled } from '@shared/inventory/types'
import { cancellationFeeAgorot } from '@shared/payments/voucherTerms'
import { CANCEL_REASON_MAX, hasCancelRequest, sendCancelRequest } from '@shared/vouchers/cancelRequestClient'
import { cancellationWindow } from '@shared/vouchers/cancellation'
import AppText from '../../../components/AppText'
import BrandLoader from '../../../components/BrandLoader'
import Button from '../../../components/Button'
import Checkbox from '../../../components/Checkbox'
import ContentText from '../../../components/ContentText'
import Notice from '../../../components/Notice'
import ScreenHeader from '../../../components/ScreenHeader'
import { useLang } from '../../../i18n/LangProvider'
import { API_BASE_URL } from '../../../lib/env'
import { cachedVoucher } from '../../../lib/openVoucher'
import { colors, radius } from '../../../theme'

export { default as ErrorBoundary } from '../../../components/RouteErrorBoundary'

type Voucher = VoucherDocument & { id: string }

// Asking to cancel a purchase (web: /member/vouchers/[voucherId]/cancel). The request goes to the team, who check the
// voucher and refund by hand (app/api/vouchers/[voucherId]/cancel-request); nothing on the pass changes here.
export default function CancelVoucherScreen() {
  const { t, lang, isRtl } = useLang()
  const { user } = useAuth()
  const { voucherId } = useLocalSearchParams<{ voucherId: string }>()
  const [voucher, setVoucher] = useState<Voucher | null | undefined>(() => (voucherId ? cachedVoucher(voucherId) : undefined))
  const [now] = useState(Date.now)
  // Whether the team already has a request; undefined until the server answers.
  const [requested, setRequested] = useState<boolean>()
  const [extendedChecked, setExtendedChecked] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<'cancel_error' | 'cancel_confirm_required' | 'cancel_extended_required' | null>(null)

  useEffect(() => {
    if (!voucherId) return
    return subscribeToVoucher(voucherId, setVoucher)
  }, [voucherId])

  useEffect(() => {
    if (!user || !voucherId) return
    let stale = false
    void user
      .getIdToken()
      .then((token) => hasCancelRequest(token, voucherId, API_BASE_URL))
      .catch(() => false)
      .then((value) => {
        if (!stale) setRequested(value)
      })
    return () => {
      stale = true
    }
  }, [user, voucherId])

  const window = voucher ? cancellationWindow(voucher, now) : null

  const submit = async () => {
    if (!user || !voucher) return
    if (window === 'extended' && !extendedChecked) return setError('cancel_extended_required')
    if (!confirmed) return setError('cancel_confirm_required')
    setError(null)
    setSending(true)
    let ok = false
    try {
      ok = await sendCancelRequest(await user.getIdToken(), voucher.id, { confirm: true, extended: window === 'extended' && extendedChecked, reason: reason.trim(), lang }, API_BASE_URL)
    } catch {}
    setSending(false)
    if (ok) setSent(true)
    else setError('cancel_error')
  }

  const fee = voucher?.amountAgorot ? cancellationFeeAgorot(voucher.amountAgorot) / 100 : 0

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('cancel_title')} fallback="/wallet" />
      {voucher === undefined || requested === undefined ? (
        <BrandLoader size="lg" fill />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="automatic">
          {voucher === null ? (
            <AppText style={styles.body}>{t('voucher_not_found')}</AppText>
          ) : (
            <View style={styles.card}>
              <AppText style={styles.business} accessibilityRole="header">{localizedBusinessName(voucher, lang).text}</AppText>
              <ContentText contentLang={localizeText(voucher.offerTitle, voucher.translations, lang, 'title').lang} style={styles.body}>
                {localizeText(voucher.offerTitle, voucher.translations, lang, 'title').text}
              </ContentText>
              {voucher.displayOrderNumber && (
                <View style={styles.row}>
                  <AppText style={styles.meta}>{t('success_order_number_label')}</AppText>
                  <AppText ltr selectable style={styles.value}>{voucher.displayOrderNumber}</AppText>
                </View>
              )}
              {!!voucher.amountAgorot && (
                <View style={styles.row}>
                  <AppText style={styles.meta}>{t('orderEmail_pricePaid')}</AppText>
                  <AppText ltr style={styles.value}>{formatPrice(voucher.amountAgorot / 100)}</AppText>
                </View>
              )}
              {voucher.takenAt && (
                <View style={styles.row}>
                  <AppText style={styles.meta}>{t('orderEmail_dateLabel')}</AppText>
                  <AppText ltr style={styles.value}>{formatNumericDate(voucher.takenAt)}</AppText>
                </View>
              )}
              <View style={styles.divider} />

              {sent ? (
                <>
                  <AppText style={styles.sectionTitle} accessibilityRole="header">{t('cancel_success_title')}</AppText>
                  <Notice message={t('cancel_success_body')} tone="success" />
                </>
              ) : requested || voucher.cancellationPending ? (
                <Notice message={t('cancel_pending')} tone="info" />
              ) : !window ? (
                <AppText style={styles.body}>{t('cancel_ineligible')}</AppText>
              ) : (
                <>
                  <AppText style={styles.body}>{t('cancel_intro')}</AppText>
                  <AppText style={styles.body}>{t(isPooled(voucher.fulfillmentType) || voucher.redemptionKind === 'code_only' ? 'cancel_check_pooled' : 'cancel_check_direct')}</AppText>
                  <AppText style={styles.body}>
                    {t('cancel_fee_line').split('{fee}').map((part, i) => (i === 0 ? part : [<AppText key="fee" ltr style={styles.body}>{formatPrice(fee)}</AppText>, part]))}
                  </AppText>
                  <AppText style={styles.body}>{t('cancel_refund_line')}</AppText>

                  {window === 'extended' && <Checkbox label={t('cancel_extended_confirm')} checked={extendedChecked} onChange={setExtendedChecked} invalid={error === 'cancel_extended_required'} />}

                  <AppText style={styles.label}>{t('cancel_reason_label')}</AppText>
                  <TextInput
                    accessibilityLabel={t('cancel_reason_label')}
                    value={reason}
                    onChangeText={setReason}
                    editable={!sending}
                    multiline
                    maxLength={CANCEL_REASON_MAX}
                    textAlignVertical="top"
                    style={[styles.input, { textAlign: isRtl ? 'right' : 'left', writingDirection: isRtl ? 'rtl' : 'ltr' }]}
                  />

                  <Checkbox label={t('cancel_confirm')} checked={confirmed} onChange={setConfirmed} invalid={error === 'cancel_confirm_required'} />
                  {error && <Notice message={t(error)} />}
                  <Button label={sending ? t('cancel_sending') : t('cancel_submit')} onPress={submit} busy={sending} large />
                </>
              )}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 608, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32 },
  card: { padding: 20, gap: 12, borderRadius: radius.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.borderLight },
  business: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.heading },
  body: { fontSize: 14, lineHeight: 21, color: colors.body },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  meta: { fontSize: 13, color: colors.textMuted },
  value: { fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  divider: { height: 1, backgroundColor: colors.borderLight },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: colors.heading },
  label: { fontSize: 13, fontWeight: '700', color: colors.textStrong },
  input: { minHeight: 96, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, fontSize: 16, color: colors.text, backgroundColor: colors.background },
})
