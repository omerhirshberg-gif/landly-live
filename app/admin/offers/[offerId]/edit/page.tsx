'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useParams, useRouter, useSearchParams } from '@/lib/admin/adminNavigation'
import Link from '@/components/admin/AdminLink'
import { adminFetch } from '@/lib/admin/adminSession'
import { formatIsraeliDate } from '@/lib/admin/formatDate'
import OfferFormFields, { offerFormTabs, voucherTermsPayload, type OfferFormValue, type StoresMode } from '@/components/admin/OfferFormFields'
import { useAdminCrumbs, useAdminParent } from '@/components/admin/AdminCrumbContext'
import Alert from '@/components/admin/Alert'
import BackLink from '@/components/admin/BackLink'
import { CardSkeletons } from '@/components/admin/Card'
import EmptyState from '@/components/admin/EmptyState'
import { ButtonSpinner, FormSection, StickyActionBar } from '@/components/admin/FormSection'
import { FormTabs, TabPanel, useFormTabs } from '@/components/admin/FormTabs'
import PageHeader from '@/components/admin/PageHeader'
import StatusBadge from '@/components/admin/StatusBadge'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import { getOffer, OfferDocument } from '@/lib/firebase/offers'
import { validateOfferPrices } from '@/lib/admin/validateOfferPrices'
import { confirmLeave, useUnsavedGuard } from '@/lib/admin/useUnsavedGuard'
import { manualOverridesOf } from '@/lib/offers/offerText'
import { useAdminT } from '@/lib/admin/translations'

/** Which store list the edit form offers: a multi-chain voucher's chains, a Raayonit perk's optional stores, or a nationwide local offer's. */
function storesModeOf(offer: OfferDocument, form: OfferFormValue): StoresMode | undefined {
  if (offer.perkScope === 'multi_chain') return 'chains'
  if (offer.fulfillmentType === 'raayonit_pool') return 'raayonit'
  return form.isNationwide ? 'nationwide' : undefined
}

/** A perk with no business edits its issuer's name; a multi-chain pass its redemption guide too. */
function issuerFieldsOf(offer: OfferDocument): 'brand' | 'chain' | undefined {
  if (offer.fulfillmentType !== 'raayonit_pool' && offer.perkScope !== 'multi_chain') return undefined
  return offer.perkScope === 'multi_chain' ? 'chain' : 'brand'
}

function toFormValue(offer: OfferDocument): OfferFormValue {
  return {
    title: offer.title,
    description: offer.description,
    originalPrice: String(offer.originalPrice),
    offerPrice: String(offer.offerPrice),
    imageUrl: offer.imageUrl,
    expiryDate: offer.expiryDate ? offer.expiryDate.toISOString().slice(0, 10) : '',
    totalQuantity: offer.totalQuantity !== null ? String(offer.totalQuantity) : '',
    unlimited: offer.totalQuantity === null,
    isBestseller: offer.isBestseller,
    isNationwide: offer.isNationwide === true,
    participatingChains: offer.participatingChains ?? [],
    participatingPlaces: offer.participatingPlaces ?? [],
    brandName: offer.brandName ?? '',
    guideHe: offer.universalRedemptionGuide?.he ?? '',
    guideEn: offer.universalRedemptionGuide?.en ?? '',
    validityDays: String(offer.validityDays),
    redemptionTerms: offer.redemptionTerms,
    redemptionMethod: offer.redemptionMethod,
    redemptionInstructions: offer.redemptionInstructions,
    translationOverrides: manualOverridesOf(offer.translations),
  }
}

// Opened from Offers it sits under Offers; opened from its business's page
// (?from=business&businessUid=…) under that business, once the offer is
// confirmed to be its. Back, Cancel and Save all return to that parent, the
// crumb before this page in the breadcrumbs (lib/admin/routes.ts).
function EditOfferForm() {
  const { t } = useAdminT()
  const { offerId } = useParams<{ offerId: string }>()
  const router = useRouter()
  const search = useSearchParams()
  const claimedBusiness = search.get('from') === 'business' ? search.get('businessUid') : null
  const tabs = useFormTabs(offerFormTabs(t))

  const [offer, setOffer] = useState<OfferDocument | null | undefined>(undefined)
  const [form, setForm] = useState<OfferFormValue | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // Saved, but a translation failed: stay to show why instead of leaving at once.
  const [savedWarning, setSavedWarning] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    getOffer(offerId).then((result) => {
      if (cancelled) return
      setOffer(result)
      setForm(result ? toFormValue(result) : null)
    })
    return () => { cancelled = true }
  }, [offerId])

  // Under its business only if it really is that business's offer; until it has loaded, as the URL says.
  const businessUid = offer === undefined ? claimedBusiness : offer && claimedBusiness === offer.businessId ? claimedBusiness : null
  useAdminCrumbs(
    useMemo(
      () => ({ businessUid, labels: offer && businessUid ? { [`/admin/businesses/${businessUid}`]: offer.businessName } : undefined }),
      [businessUid, offer]
    )
  )
  const parent = useAdminParent()
  const backHref = parent?.href ?? '/admin/offers'

  const initial = useMemo(() => (offer ? JSON.stringify(toFormValue(offer)) : null), [offer])
  const dirty = !!form && initial !== null && JSON.stringify(form) !== initial && !savedWarning
  useUnsavedGuard(dirty && !submitting)

  const updateForm = <K extends keyof OfferFormValue>(key: K, value: OfferFormValue[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form || !offer) return
    const originalPrice = Number(form.originalPrice)
    const offerPrice = Number(form.offerPrice)
    const priceError = validateOfferPrices(originalPrice, offerPrice)
    if (priceError) {
      setError(priceError)
      tabs.setActive('pricing')
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const res = await adminFetch(`/api/admin/offers/${offerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offer: {
            title: form.title,
            description: form.description,
            originalPrice,
            offerPrice,
            imageUrl: form.imageUrl,
            expiryDate: form.expiryDate || null,
            totalQuantity: form.unlimited || !form.totalQuantity ? null : Number(form.totalQuantity),
            isBestseller: form.isBestseller,
            isNationwide: form.isNationwide,
            participatingChains: form.participatingChains,
            participatingPlaces: form.participatingPlaces,
            ...voucherTermsPayload(form),
          },
          ...(issuerFieldsOf(offer) ? { perk: { brandName: form.brandName, ...(offer.perkScope === 'multi_chain' ? { universalRedemptionGuide: { he: form.guideHe, en: form.guideEn } } : {}) } } : {}),
          translationOverrides: form.translationOverrides,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? t('editOffer.errorGeneric'))
        setSubmitting(false)
        return
      }
      if (data.translationWarning) {
        setSavedWarning(data.translationWarning)
        setSubmitting(false)
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      router.push(backHref)
    } catch {
      setError(t('editOffer.errorRetry'))
      setSubmitting(false)
    }
  }

  if (offer === undefined) {
    return (
      <div className="max-w-3xl space-y-4">
        <CardSkeletons count={1} className="h-24" />
        <CardSkeletons count={1} className="h-96" />
      </div>
    )
  }
  if (offer === null) {
    return (
      <div className="max-w-3xl">
        <BackLink />
        <EmptyState icon="fa-tags" title={t('editOffer.notFound')} description={t('editOffer.mayBeDeleted')} />
      </div>
    )
  }

  return (
    <div className="max-w-4xl">
      <BackLink />
      <PageHeader title={t('editOffer.title')} subtitle={<bdi dir="auto">{offer.title}</bdi>} />

      {error && <Alert className="mb-6">{error}</Alert>}
      {savedWarning && (
        <Alert tone="warning" className="mb-6">
          <p>{t('editOffer.savedWarning', { warning: savedWarning })}</p>
          <Link href={backHref} className={`${SECONDARY_BUTTON} mt-3`}>
            {t('common.done')}
          </Link>
        </Alert>
      )}

      <FormSection icon="fa-store" title={t('editOffer.fixedTitle')} description={t('editOffer.fixedDesc')}>
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-adm-muted">{t('editOffer.business')}</dt>
            <dd className="mt-1 font-semibold text-adm-text">
              <Link href={`/admin/businesses/${offer.businessId}`} className="hover:text-adm-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent">
                <bdi dir="auto">{offer.businessName}</bdi>
              </Link>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-adm-muted">{t('editOffer.category')}</dt>
            <dd className="mt-1">
              <StatusBadge tone="blue">
                <span dir="auto">{offer.category}</span>
              </StatusBadge>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider text-adm-muted">{t('editOffer.created')}</dt>
            <dd className="mt-1 font-semibold text-adm-text"><bdi dir="ltr">{formatIsraeliDate(offer.createdAt)}</bdi></dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-adm-muted">
          {t('editOffer.fixedNote')}
        </p>
      </FormSection>

      {form && (
        <form className="mt-6 pb-28" onSubmit={handleSubmit} {...tabs.formProps}>
          <FormTabs state={tabs} label={t('editOffer.sections')} />
          {offerFormTabs(t).map((tab) => (
            <TabPanel key={tab.id} state={tabs} tab={tab.id}>
              <FormSection icon={tab.icon} title={tab.label} description={t('editOffer.tabDesc')}>
                <OfferFormFields value={form} onChange={updateForm} translations={offer.translations} section={tab.id} showNationwide={offer.fulfillmentType === 'direct_merchant' && offer.perkScope !== 'multi_chain'} storesField={storesModeOf(offer, form)} issuerFields={issuerFieldsOf(offer)} />
              </FormSection>
            </TabPanel>
          ))}
          <StickyActionBar status={dirty ? t('editOffer.unsaved') : t('editOffer.noChanges')}>
            <button
              type="button"
              className={SECONDARY_BUTTON}
              disabled={submitting}
              onClick={() => {
                if (confirmLeave(dirty)) router.push(backHref)
              }}
            >
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={submitting} aria-busy={submitting} className={PRIMARY_BUTTON}>
              {submitting && <ButtonSpinner />}
              {submitting ? t('editOffer.saving') : t('editOffer.save')}
            </button>
          </StickyActionBar>
        </form>
      )}
    </div>
  )
}

export default function EditOfferPage() {
  // useSearchParams needs a Suspense boundary to prerender.
  return (
    <Suspense fallback={null}>
      <EditOfferForm />
    </Suspense>
  )
}
