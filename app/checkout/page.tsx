'use client'

import { superTavHeadline } from '@/lib/offers/superTav'
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CalendarCheck, CircleAlert, History, LoaderCircle, Lock, PiggyBank, Play, RotateCw } from 'lucide-react'
import BrandLoader from '@/components/ui/BrandLoader'
import Navbar from '@/components/layout/Navbar'
import BackButton from '@/components/navigation/BackButton'
import TranzilaPaymentWidget from '@/components/checkout/TranzilaPaymentWidget'
import DevSandboxPaymentWidget from '@/components/checkout/DevSandboxPaymentWidget'
import CheckoutSteps from '@/components/checkout/CheckoutSteps'
import CheckoutTrustBadges from '@/components/checkout/CheckoutTrustBadges'
import ConsentText from '@/components/auth/entrance/ConsentText'
import Checkbox from '@/components/auth/entrance/Checkbox'
import MerchantBadge from '@/components/discover/MerchantBadge'
import IssuerAttribution from '@/components/member/IssuerAttribution'
import VoucherRules from '@/components/legal/VoucherRules'
import PerkImage from '@/components/discover/PerkImage'
import { purchaseMediaProps } from '@/lib/offers/merchantLogoProps'
import { RAAYONIT_ISSUER } from '@/lib/payments/issuer'
import { isPooled, parseFulfillmentType } from '@/lib/inventory/types'
import RedemptionBadge from '@/components/discover/RedemptionBadge'
import { useLang } from '@/lib/i18n/useLang'
import { localizeText } from '@/lib/i18n/contentTranslation'
import { localizedBusinessName } from '@/lib/business/businessText'
import type { OfferTranslations } from '@/lib/offers/offerText'
import { useAuth } from '@/lib/firebase/useAuth'
import { getOffer, type OfferDocument } from '@/lib/firebase/offers'
import { useOnboardingGuard } from '@/components/auth/useOnboardingGuard'
import { formatPrice, priceDifference } from '@/lib/format'
import { cancellationFeeAgorot } from '@/lib/payments/voucherTerms'
import { localizedApiError } from '@/lib/api/apiError'
import type { HostedPaymentParams } from '@/lib/payments/hostedFieldsProtocol'

type CheckoutStep = 'summary' | 'payment'

// What /api/payments/initiate returns: the order as frozen when it was created.
interface OrderSummary {
  orderId: string
  amount: number
  originalPrice: number | null
  offerTitle: string
  businessName: string
  validityDays: number
  redemptionTerms: string
  translations?: OfferTranslations | null
  /** The business's logo and the offer's picture, frozen with the order; empty for older orders. */
  businessLogoUrl?: string
  offerImageUrl?: string
  fulfillmentType?: string | null
  termsAccepted: boolean
  /** A local development sandbox order (lib/payments/devSandbox.ts). */
  sandbox: boolean
  /** A sandbox order left unfinished earlier, picked up again. */
  resumed: boolean
  /** Live terminal, after Pay: the Handshake and notify URL for Hosted Fields (lib/payments/hostedFieldsProtocol.ts). */
  payment?: HostedPaymentParams | null
}

// `restart` only means something to the local dev sandbox (lib/payments/devSandbox.ts). `orderId` is the order this checkout already
// opened: a call that names it never opens another one for a voucher that can be bought again (lib/payments/checkoutSlot.ts).
async function initiate(idToken: string, offerId: string, orderId: string | null, acceptTerms: boolean, restart = false, variantPoolId: string | null = null) {
  const res = await fetch('/api/payments/initiate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ offerId, repeat: true, ...(orderId && { orderId }), ...(acceptTerms && { acceptTerms: true }), ...(restart && { restart: true }), ...(variantPoolId && { variantPoolId }) }),
  })
  // A non-JSON error page (a proxy, a crashed dev server) still reads as an error.
  return { ok: res.ok, data: await res.json().catch(() => ({})) }
}

// The order summary is the member's pre-contract disclosure: the itemised
// price (VAT included), what the voucher is valid for and under which terms,
// and the cancellation policy. Accepting the Terms is clickwrap: the line
// above the Pay button says that paying accepts them, and Pay records it on
// the order (termsAcceptedAt) before the payment step.
//
// The order freezes the price and terms; the photo, category and redemption
// method come from the live offer, for show only. On phones the Pay bar
// sticks to the bottom of the screen, clear of the home indicator.
function CheckoutContent() {
  const { t, lang } = useLang()
  const { user, loading } = useAuth()
  // Onboarding first: a member mid-wizard is sent back to it.
  const held = useOnboardingGuard()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [step, setStep] = useState<CheckoutStep>('summary')
  const [order, setOrder] = useState<OrderSummary | null>(null)
  const [offer, setOffer] = useState<OfferDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The server switched these vouchers off after this page (or the one before it) was opened.
  const [unavailable, setUnavailable] = useState(false)
  const [proceeding, setProceeding] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  const [showResume, setShowResume] = useState(false)
  const [restarting, setRestarting] = useState(false)

  const offerId = searchParams.get('offerId')
  // The voucher value picked on a multi-denomination offer (a pool id); the server prices from its own list.
  const variantPoolId = searchParams.get('variant')
  // The order this checkout opened, kept in the address (?order=) so a reload or Back reopens it instead of starting another.
  const pinned = useRef(searchParams.get('order'))
  const adopt = useCallback((data: OrderSummary & { settled?: boolean }): boolean => {
    if (data.settled) {
      router.replace(`/order-success?orderId=${encodeURIComponent(data.orderId)}`)
      return false
    }
    pinned.current = data.orderId
    const url = new URL(window.location.href)
    if (url.searchParams.get('order') !== data.orderId) {
      url.searchParams.set('order', data.orderId)
      window.history.replaceState(null, '', url)
    }
    setOrder(data)
    return true
  }, [router])

  useEffect(() => {
    if (!loading && !user) router.replace('/login')
  }, [loading, user, router])

  useEffect(() => {
    if (!offerId) {
      router.replace('/categories')
      return
    }
    // No order is created for a member who still owes onboarding.
    if (!user || held) return

    let cancelled = false
    ;(async () => {
      try {
        const { ok, data } = await initiate(await user.getIdToken(), offerId, pinned.current, false, false, variantPoolId)
        if (cancelled) return
        if (!ok) {
          if (data.code === 'raayonit_unavailable') setUnavailable(true)
          setError(localizedApiError(data, t, 'checkout_error_generic'))
          return
        }
        if (!adopt(data)) return
        if (data.sandbox && data.resumed) setShowResume(true)
      } catch {
        if (!cancelled) setError(t('checkout_error_generic'))
      }
    })()
    return () => { cancelled = true }
  }, [user, held, offerId, variantPoolId, router, t, adopt])

  // The photo is decoration: without it the summary shows the category panel.
  useEffect(() => {
    if (!offerId) return
    let cancelled = false
    getOffer(offerId)
      .then((next) => { if (!cancelled) setOffer(next) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [offerId])
  // The purchase and cancellation terms: never pre-ticked, and required to pay.
  const [agreed, setAgreed] = useState(false)
  const [termsMissing, setTermsMissing] = useState(false)


  const handlePay = async () => {
    if (!user || !offerId) return
    setPayError(null)
    setProceeding(true)
    try {
      const { ok, data } = await initiate(await user.getIdToken(), offerId, pinned.current, true, false, variantPoolId)
      if (!ok) {
        if (data.code === 'raayonit_unavailable') setUnavailable(true)
        else setPayError(data.code === 'daily_limit' ? t('api_err_daily_limit') : data.error ?? t('checkout_error_generic'))
        return
      }
      // A live order arrives with its Handshake; a sandbox order has none and shows its own widget.
      if (adopt(data)) setStep('payment')
    } catch {
      setPayError(t('checkout_error_generic'))
    } finally {
      setProceeding(false)
    }
  }

  // A new Handshake (thtk) for the same frozen order: the old one lasts 20 minutes. Idempotent on the server.
  const refreshing = useRef(false)
  const refreshPayment = useCallback(async () => {
    if (!user || !offerId || refreshing.current) return
    refreshing.current = true
    try {
      const { ok, data } = await initiate(await user.getIdToken(), offerId, pinned.current, true, false, variantPoolId)
      if (ok) adopt(data)
      // Said above the card step, which stays mounted: a charge may already be in flight.
      else if (data.code === 'raayonit_unavailable') setUnavailable(true)
    } finally {
      refreshing.current = false
    }
  }, [user, offerId, variantPoolId, adopt])

  // Sandbox only: carry on with the unfinished test order.
  const handleResume = () => {
    setShowResume(false)
    if (order?.termsAccepted) setStep('payment')
  }

  // Sandbox only: archive the unfinished test order and open a fresh one.
  const handleRestart = async () => {
    if (!user || !offerId) return
    setPayError(null)
    setRestarting(true)
    try {
      const { ok, data } = await initiate(await user.getIdToken(), offerId, pinned.current, false, true, variantPoolId)
      if (!ok) {
        if (data.code === 'raayonit_unavailable') setUnavailable(true)
        else setPayError(data.code === 'daily_limit' ? t('api_err_daily_limit') : data.error ?? t('checkout_error_generic'))
        return
      }
      if (!adopt(data)) return
      setShowResume(false)
      setStep('summary')
    } catch {
      setPayError(t('checkout_error_generic'))
    } finally {
      setRestarting(false)
    }
  }

  const backFallback = offerId ? `/offers/${encodeURIComponent(offerId)}` : '/categories'

  if (loading || !user || held || (!order && !error)) {
    return (
      <>
        <Navbar />
        <main className="checkout-canvas below-header flex min-h-screen min-h-dvh flex-col">
          <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-3 px-5 pb-16 text-slate-500 sm:px-6">
            <BrandLoader size="lg" label={t('checkout_loading')} />
            <span aria-hidden="true" className="text-sm">{t('checkout_loading')}</span>
          </div>
        </main>
      </>
    )
  }

  const media = order ? purchaseMediaProps({ order, offer }) : null
  const orderHeadline = order ? superTavHeadline(order, t('super_tav_headline')) : null
  const discount = order?.originalPrice ? priceDifference(order.originalPrice, order.amount) : 0
  const fee = order ? cancellationFeeAgorot(Math.round(order.amount * 100)) / 100 : 0
  const priceBlock = order ? (
                  <div className="rounded-2xl bg-gradient-to-br from-brandTint to-white p-5 sm:p-6 ring-1 ring-brandLight">
                    <dl className="space-y-3">
                      {order.originalPrice !== null && discount > 0 && (
                        <>
                          <div className="flex items-center justify-between text-sm">
                            <dt className="text-slate-500">{t('checkout_original_price_label')}</dt>
                            <dd className="text-slate-500 line-through" dir="ltr">{formatPrice(order.originalPrice)}</dd>
                          </div>
                          <div className="flex items-center justify-between text-sm">
                            <dt className="text-slate-500">{t('checkout_discount_label')}</dt>
                            <dd className="font-semibold text-emerald-700" dir="ltr">-{formatPrice(discount)}</dd>
                          </div>
                        </>
                      )}
                      <div className="flex items-end justify-between gap-4 pt-1">
                        <dt className="text-base font-bold text-ink">{t('checkout_total_label')}</dt>
                        <dd className="text-3xl font-black tracking-tight text-brand" dir="ltr">{formatPrice(order.amount)}</dd>
                      </div>
                    </dl>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">{t('checkout_vat_note')}</p>
                      {discount > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
                          <PiggyBank aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>{t('checkout_you_save').replace('{amount}', formatPrice(discount))}</span>
                        </span>
                      )}
                    </div>
                  </div>
  ) : null

  const payLabel = order ? t('checkout_pay_button').replace('{price}', formatPrice(order.amount)) : ''

  return (
    <>
      <Navbar />
      <main className="checkout-canvas below-header min-h-screen min-h-dvh">
        <div className="mx-auto max-w-xl px-5 sm:px-6 pt-4 sm:pt-8 pb-6 sm:pb-12 lg:max-w-6xl lg:px-8 lg:pt-10 lg:pb-16">
          <BackButton fallback={backFallback} className="mb-3" />
          <div className="mb-6 lg:mb-8 lg:flex lg:items-end lg:justify-between lg:gap-8">
            <div>
              <div className="text-xs font-bold tracking-widest text-brand uppercase mb-1">{t('checkout_label')}</div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-ink">{t('checkout_title')}</h1>
            </div>
            {order && !(unavailable && step === 'summary') && <CheckoutSteps current={step} />}
          </div>

          {unavailable && (
            <div role="alert" className={`rounded-3xl border border-slate-200/80 bg-white/80 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] backdrop-blur-md lg:mx-auto lg:max-w-xl ${order && step === 'payment' ? 'mb-5 p-4' : 'p-6 sm:p-8'}`}>
              <span aria-hidden="true" className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-blue-50 to-indigo-50 text-brand ring-1 ring-brandLight">
                <CircleAlert className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <p className="text-sm font-semibold text-slate-700">{t('api_err_raayonit_unavailable')}</p>
              {!(order && step === 'payment') && (
                <Link href="/categories" className="ds-btn ds-btn-secondary ds-btn-md ds-btn-wrap mt-5">{t('wishlist_popover_browse')}</Link>
              )}
            </div>
          )}

          {error && !order && !unavailable && (
            <div role="alert" className="bg-white border border-slate-100 rounded-3xl p-6 sm:p-8 shadow-card text-center lg:mx-auto lg:max-w-xl">
              <CircleAlert aria-hidden="true" className="mx-auto mb-3 h-7 w-7 text-red-500" strokeWidth={1.75} />
              <p className="text-sm text-slate-600">{error}</p>
            </div>
          )}

          {order && !unavailable && step === 'summary' && order.sandbox && showResume && (
            <section aria-labelledby="checkout-resume-heading" className="bg-amber-50 border border-amber-200 rounded-2xl p-5 mb-4">
              <h2 id="checkout-resume-heading" className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <History aria-hidden="true" className="h-4 w-4 flex-shrink-0" strokeWidth={1.75} />
                <span>{t('checkout_sandbox_resume_title')}</span>
              </h2>
              <p className="text-sm text-amber-900/80 mt-1 leading-relaxed">{t('checkout_sandbox_resume_sub')}</p>
              <div className="flex flex-col sm:flex-row gap-3 mt-4">
                <button
                  type="button"
                  onClick={handleResume}
                  disabled={restarting}
                  className="ds-btn ds-btn-primary ds-btn-md ds-btn-wrap flex-1"
                >
                  <Play aria-hidden="true" className="h-3.5 w-3.5 rtl:-scale-x-100" strokeWidth={2} />
                  <span>{t('checkout_sandbox_resume_button')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestart}
                  disabled={restarting}
                  aria-busy={restarting || undefined}
                  className="ds-btn ds-btn-secondary ds-btn-md ds-btn-wrap flex-1"
                >
                  {restarting ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" strokeWidth={2} /> : <RotateCw aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />}
                  <span>{t('checkout_sandbox_reset_button')}</span>
                </button>
              </div>
            </section>
          )}

          {order && !unavailable && step === 'summary' && (
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-8">
              <div className="min-w-0">
              <article className="relative overflow-hidden rounded-3xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_40px_-20px_rgba(0,56,184,0.35)] ring-1 ring-slate-200/70">
                <div aria-hidden="true" className="h-1.5 bg-gradient-to-r from-brand to-emerald-500" />
                <div className="p-5 sm:p-7">
                  {/* Who and what: photo (or the category panel), business, offer, method. */}
                  <div className="flex items-center gap-4">
                    {media?.badge && <MerchantBadge size="lg" {...media.badge} />}
                    {!media?.badge && !!media?.photoUrl && (
                      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-brandTint ring-1 ring-slate-200/70">
                        <PerkImage src={media.photoUrl} alt="" category={offer?.category ?? ''} businessName="" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      {/* A Super Tav leads with its value ("Super Tav — ₪100 Value"), the business on the line below. */}
                      {orderHeadline ? (
                        <>
                          <h2 className="text-lg font-bold leading-snug text-ink tabular-nums" dir="auto">{orderHeadline}</h2>
                          <div className="mt-1 text-xs font-bold tracking-widest text-brand uppercase truncate" dir="auto">{localizedBusinessName(order, lang).text}</div>
                        </>
                      ) : (
                        <>
                          <div className="text-xs font-bold tracking-widest text-brand uppercase truncate" dir="auto">{localizedBusinessName(order, lang).text}</div>
                          <h2 className="mt-1 text-lg font-bold leading-snug text-ink" dir="auto">{localizeText(order.offerTitle, order.translations, lang, 'title').text}</h2>
                        </>
                      )}
                      {offer && <RedemptionBadge method={offer.redemptionMethod} className="mt-2" />}
                    </div>
                  </div>

                  {(order.fulfillmentType === 'raayonit_pool' || (!!offer && isPooled(offer.fulfillmentType))) && (
                    <IssuerAttribution issuer={RAAYONIT_ISSUER} lang={lang} note={t('voucher_valid_years')} className="mt-6" />
                  )}

                  {/* Phones and tablets: the price sits in the flow; from 1024px it lives in the sticky summary beside it. */}
                  <div className="lg:hidden">{priceBlock}</div>

                  <div className="lg:mt-8 lg:grid lg:grid-cols-2 lg:gap-10">
                  <section aria-labelledby="checkout-voucher-heading" className="mt-8 lg:mt-0">
                    <h2 id="checkout-voucher-heading" className="text-sm font-bold text-ink mb-3">{t('checkout_voucher_details_title')}</h2>
                    <p className="flex items-center gap-2 text-sm text-slate-600">
                      <span aria-hidden="true" className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-sky-200/60 bg-brandTint text-brand">
                        <CalendarCheck aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </span>
                      <span>{offer?.fulfillmentType === 'raayonit_pool' ? t('voucher_valid_years') : t('checkout_validity').replace('{days}', String(order.validityDays))}</span>
                    </p>
                    {localizeText(order.redemptionTerms, order.translations, lang, 'redemptionTerms').text && (
                      <div className="mt-4 rounded-xl bg-slate-50 p-4">
                        <h3 className="text-xs font-bold text-slate-700 mb-1">{t('voucher_redemption_terms_label')}</h3>
                        <p className="text-sm text-slate-600 leading-[1.7] whitespace-pre-line" dir="auto">{localizeText(order.redemptionTerms, order.translations, lang, 'redemptionTerms').text}</p>
                      </div>
                    )}
                  </section>

                  <section aria-labelledby="checkout-cancellation-heading" className="mt-8 border-t border-slate-100 pt-7 lg:mt-0 lg:border-t-0 lg:border-s lg:pt-0 lg:ps-10">
                    <h2 id="checkout-cancellation-heading" className="text-sm font-bold text-ink mb-3">{t('checkout_cancellation_title')}</h2>
                    <p className="text-sm text-slate-600 leading-[1.7]">
                      {t('checkout_cancellation_body').split('{fee}').map((part, i) => (i === 0 ? part : <Fragment key="fee"><bdi dir="ltr">{formatPrice(fee)}</bdi>{part}</Fragment>))}
                      <span className="mt-2 block">{t('checkout_cancellation_extended')}</span>
                      <span className="mt-2 block">{t('checkout_cancellation_dated')}</span>
                    </p>
                    <VoucherRules type={parseFulfillmentType(order.fulfillmentType ?? offer?.fulfillmentType)} className="mt-5 border-t border-slate-100 pt-4" />
                  </section>
                  </div>

                </div>
              </article>
              <CheckoutTrustBadges className="mt-5 hidden lg:mt-6 lg:grid lg:grid-cols-3" />
              </div>

              <aside className="lg:sticky lg:top-24">
              <div className="hidden lg:mb-5 lg:block lg:rounded-3xl lg:bg-white lg:p-3 lg:shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_40px_-20px_rgba(0,56,184,0.35)] lg:ring-1 lg:ring-slate-200/70">{priceBlock}</div>
              <CheckoutTrustBadges className="mt-5 lg:hidden" />

              {/* Sticky on phones (above the home indicator), in the flow from 640px. */}
              <div className="checkout-paybar sticky bottom-0 z-10 -mx-5 mt-5 px-5 pt-4 sm:static sm:mx-0 sm:px-0 sm:pt-0">
                <div className="mb-4">
                  <Checkbox
                    label={<ConsentText template={t('checkout_confirm')} t={t} />}
                    checked={agreed}
                    onChange={(checked) => {
                      setAgreed(checked)
                      setTermsMissing(false)
                    }}
                    invalid={termsMissing}
                    describedBy={termsMissing ? 'checkout-terms-error' : undefined}
                  />
                </div>
                {termsMissing && (
                  <p id="checkout-terms-error" role="alert" className="mb-3 text-center text-sm font-semibold text-red-700">{t('checkout_confirm_required')}</p>
                )}
                {payError && (
                  <p role="alert" className="mb-3 text-center text-sm font-semibold text-red-600">{payError}</p>
                )}
                <button
                  type="button"
                  onClick={() => (agreed ? void handlePay() : setTermsMissing(true))}
                  disabled={proceeding}
                  aria-busy={proceeding || undefined}
                  className="checkout-pay ds-btn ds-btn-primary ds-btn-wrap w-full"
                >
                  {proceeding ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={2} /> : <Lock aria-hidden="true" className="h-4 w-4" strokeWidth={2} />}
                  <span dir="auto">{payLabel}</span>
                </button>
              </div>
              </aside>
            </div>
          )}

          {order && step === 'payment' && (
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-8">
              <div className="min-w-0">
                {order.sandbox ? (
                  <DevSandboxPaymentWidget orderId={order.orderId} offerTitle={localizeText(order.offerTitle, order.translations, lang, 'title').text} amount={order.amount} onBack={() => setStep('summary')} />
                ) : (
                  <TranzilaPaymentWidget orderId={order.orderId} payment={order.payment ?? null} onRefreshPayment={refreshPayment} offerTitle={localizeText(order.offerTitle, order.translations, lang, 'title').text} amount={order.amount} onBack={() => setStep('summary')} />
                )}
              </div>
              {/* Desktop only: what is being paid for stays beside the payment. */}
              <aside className="hidden lg:sticky lg:top-24 lg:block">
                <div className="rounded-3xl bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_40px_-20px_rgba(0,56,184,0.35)] ring-1 ring-slate-200/70">
                  <div className="flex items-center gap-4">
                    {media?.badge && <MerchantBadge size="lg" {...media.badge} />}
                    {!media?.badge && !!media?.photoUrl && (
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-brandTint ring-1 ring-slate-200/70">
                        <PerkImage src={media.photoUrl} alt="" category={offer?.category ?? ''} businessName="" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold uppercase tracking-widest text-brand" dir="auto">{localizedBusinessName(order, lang).text}</div>
                      <div className="mt-1 font-bold leading-snug text-ink" dir="auto">{orderHeadline ?? localizeText(order.offerTitle, order.translations, lang, 'title').text}</div>
                    </div>
                  </div>
                  <div className="mt-4">{priceBlock}</div>
                </div>
                <CheckoutTrustBadges className="mt-5" />
              </aside>
            </div>
          )}
        </div>
      </main>
    </>
  )
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={null}>
      <CheckoutContent />
    </Suspense>
  )
}
