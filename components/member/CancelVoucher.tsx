'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Navbar from '@/components/layout/Navbar'
import BackButton from '@/components/navigation/BackButton'
import BrandLoader from '@/components/ui/BrandLoader'
import Checkbox from '@/components/auth/entrance/Checkbox'
import { useOnboardingGuard } from '@/components/auth/useOnboardingGuard'
import { useLang } from '@/lib/i18n/useLang'
import { useAuth } from '@/lib/firebase/useAuth'
import { localizeText } from '@/lib/i18n/contentTranslation'
import { isPooled } from '@/lib/inventory/types'
import { localizedBusinessName } from '@/lib/business/businessText'
import { formatNumericDate, formatPrice } from '@/lib/format'
import { cancellationFeeAgorot } from '@/lib/payments/voucherTerms'
import { subscribeToVoucher, type VoucherDocument } from '@/lib/firebase/vouchers'
import { CANCEL_REASON_MAX, hasCancelRequest, sendCancelRequest } from '@/lib/vouchers/cancelRequestClient'
import { cancellationWindow } from '@/lib/vouchers/cancellation'

type Voucher = VoucherDocument & { id: string }

// Asking to cancel a purchase (app: src/app/voucher/cancel/[voucherId].tsx). The request goes to the team, who check the
// voucher and refund by hand (app/api/vouchers/[voucherId]/cancel-request); nothing on the pass changes here.
export default function CancelVoucher() {
  const { t, lang } = useLang()
  const { user, loading } = useAuth()
  const held = useOnboardingGuard()
  const router = useRouter()
  const { voucherId } = useParams<{ voucherId: string }>()
  const [voucher, setVoucher] = useState<Voucher | null | undefined>(undefined)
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
    if (!loading && !user) router.replace('/login')
  }, [loading, user, router])

  useEffect(() => {
    if (!user || !voucherId) return
    return subscribeToVoucher(voucherId, setVoucher)
  }, [user, voucherId])

  useEffect(() => {
    if (!user || !voucherId) return
    let stale = false
    void user
      .getIdToken()
      .then((token) => hasCancelRequest(token, voucherId, ''))
      .catch(() => false)
      .then((value) => {
        if (!stale) setRequested(value)
      })
    return () => {
      stale = true
    }
  }, [user, voucherId])

  const window = voucher ? cancellationWindow(voucher, now) : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!user || !voucher) return
    if (window === 'extended' && !extendedChecked) return setError('cancel_extended_required')
    if (!confirmed) return setError('cancel_confirm_required')
    setError(null)
    setSending(true)
    let ok = false
    try {
      ok = await sendCancelRequest(await user.getIdToken(), voucher.id, { confirm: true, extended: window === 'extended' && extendedChecked, reason: reason.trim(), lang }, '')
    } catch {}
    setSending(false)
    if (ok) setSent(true)
    else setError('cancel_error')
  }

  const ready = !loading && !!user && !held && voucher !== undefined && requested !== undefined
  const fee = voucher?.amountAgorot ? cancellationFeeAgorot(voucher.amountAgorot) / 100 : 0
  const [feeBefore, feeAfter = ''] = t('cancel_fee_line').split('{fee}')

  return (
    <>
      <Navbar />
      <main id="main-content" className="below-header member-canvas min-h-screen min-h-dvh">
        <div className="mx-auto w-full max-w-xl px-5 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-8">
          <BackButton fallback={`/member/vouchers/${voucherId}`} label={t('voucher_page_title')} className="mb-3" />
          {!ready ? (
            <BrandLoader size="lg" />
          ) : (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:p-8">
              <h1 className="text-2xl font-extrabold tracking-tight text-ink">{t('cancel_title')}</h1>
              {voucher === null ? (
                <p role="alert" className="mt-4 text-sm text-slate-600">{t('voucher_not_found')}</p>
              ) : (
                <>
                  <p className="mt-4 break-words text-lg font-bold text-ink" dir="auto">{localizedBusinessName(voucher, lang).text}</p>
                  <p className="text-sm text-slate-600" dir="auto">{localizeText(voucher.offerTitle, voucher.translations, lang, 'title').text}</p>
                  <dl className="mt-4 space-y-2 border-b border-slate-100 pb-4 text-sm">
                    {[
                      [t('success_order_number_label'), voucher.displayOrderNumber],
                      [t('orderEmail_pricePaid'), voucher.amountAgorot ? formatPrice(voucher.amountAgorot / 100) : null],
                      [t('orderEmail_dateLabel'), voucher.takenAt ? formatNumericDate(voucher.takenAt) : null],
                    ].map(([label, value]) =>
                      value ? (
                        <div key={label} className="flex flex-wrap justify-between gap-2">
                          <dt className="text-slate-500">{label}</dt>
                          <dd className="font-bold tabular-nums text-slate-800"><bdi dir="ltr">{value}</bdi></dd>
                        </div>
                      ) : null
                    )}
                  </dl>

                  {sent ? (
                    <div role="status" className="mt-4">
                      <h2 className="text-lg font-bold text-ink">{t('cancel_success_title')}</h2>
                      <p className="mt-2 rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-800">{t('cancel_success_body')}</p>
                    </div>
                  ) : requested || voucher.cancellationPending ? (
                    <p role="status" className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm font-semibold text-brand">{t('cancel_pending')}</p>
                  ) : !window ? (
                    <p className="mt-4 text-sm leading-6 text-slate-600">{t('cancel_ineligible')}</p>
                  ) : (
                    <form onSubmit={submit} noValidate className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
                      <p>{t('cancel_intro')}</p>
                      <p>{t(isPooled(voucher.fulfillmentType) || voucher.redemptionKind === 'code_only' ? 'cancel_check_pooled' : 'cancel_check_direct')}</p>
                      <p>{feeBefore}<bdi dir="ltr">{formatPrice(fee)}</bdi>{feeAfter}</p>
                      <p>{t('cancel_refund_line')}</p>
                      {window === 'extended' && (
                        <Checkbox label={t('cancel_extended_confirm')} checked={extendedChecked} onChange={setExtendedChecked} invalid={error === 'cancel_extended_required'} />
                      )}
                      <div>
                        <label htmlFor="cancel-reason" className="mb-1.5 block text-meta font-bold text-slate-700">{t('cancel_reason_label')}</label>
                        <textarea
                          id="cancel-reason"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          maxLength={CANCEL_REASON_MAX}
                          disabled={sending}
                          rows={3}
                          dir="auto"
                          className="inp-consumer w-full"
                        />
                      </div>
                      <Checkbox label={t('cancel_confirm')} checked={confirmed} onChange={setConfirmed} invalid={error === 'cancel_confirm_required'} />
                      {error && <p role="alert" className="font-semibold text-red-700">{t(error)}</p>}
                      <button type="submit" disabled={sending} aria-busy={sending || undefined} className="ds-btn ds-btn-primary ds-btn-wrap w-full">
                        {sending ? t('cancel_sending') : t('cancel_submit')}
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </main>
    </>
  )
}
