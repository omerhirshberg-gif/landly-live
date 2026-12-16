import { NextResponse } from 'next/server'
import { Timestamp } from 'firebase-admin/firestore'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { endOfIsraelDay } from '@/lib/admin/expiryDate'
import { isOfferActive } from '@/lib/admin/offerStatus'
import { adminListParams, adminNextCursor } from '@/lib/admin/adminList'
import { chunked, IN_QUERY_LIMIT } from '@/lib/firebase/batching'
import { revalidateGuestHome } from '@/lib/admin/revalidateHome'
import { isValidImageUrl } from '@/lib/admin/validateImageUrl'
import { validateOfferPrices } from '@/lib/admin/validateOfferPrices'
import { parseOfferVoucherTerms } from '@/lib/payments/voucherTerms'
import { imageUrlProblem, normalizeImageUrl } from '@/lib/offers/imageUrl'
import { parseOfferRedemption } from '@/lib/offers/redemption'
import { getAdminAuth, getAdminDb } from '@/lib/firebase/admin'
import { offerPlaceFields, parseGeoAddress } from '@/lib/geo'
import { offerTextSource, translationsForSave } from '@/lib/translate/translateOfferOnSave'
import { parseTranslationOverrides } from '@/lib/translate/offerTranslations'
import { parseBusinessNameOverrides } from '@/lib/translate/businessTranslations'
import { businessTranslationsForSave } from '@/lib/translate/translateBusinessOnSave'
import { parseBusinessTranslations } from '@/lib/business/businessText'
import { parseLogoUrl } from '@/lib/business/businessLogo'
import { parseBusinessPhone } from '@/lib/admin/businessPhone'
import { isCommissionRate, isPaymentTerms } from '@/lib/merchants/terms'
import { parsePerkScopeFields } from '@/lib/offers/perkScope'

interface RequestBody {
  business: {
    businessName: string
    businessId: string
    category: string
    location: string
    loginEmail: string
    loginPassword: string
    /** Picked from Places autocomplete; absent when the admin typed a free-text location. */
    address?: unknown
    /** Uploaded (logos/…) or pasted; copied onto the business's offers. Absent or '' = none. */
    logoUrl?: unknown
    /** Optional contact number, local Israeli or "+country"; stored as E.164. */
    phone?: unknown
    /** A nationwide chain / multi-branch business: its location is optional (headquarters only) and its offers carry no address. */
    isChain?: unknown
  }
  offer: {
    title: string
    description: string
    originalPrice: number
    offerPrice: number
    imageUrl?: string
    expiryDate: string | null
    totalQuantity: number | null
    isBestseller?: boolean
    validityDays?: number
    redemptionTerms?: string
    redemptionMethod?: string
    redemptionInstructions?: string
    /** Absent reads as true for a chain business, false otherwise. */
    isNationwide?: unknown
    participatingChains?: unknown
    participatingPlaces?: unknown
  }
  translationOverrides?: unknown
  /** The admin's own wording for the business name, per language. */
  businessNameOverrides?: unknown
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

export async function GET(request: Request) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError

  const adminDb = getAdminDb()
  const scope = 'admin:businesses'
  let page
  try { page = adminListParams(request, scope) }
  catch (error) { return badRequest(error instanceof Error ? error.message : 'Invalid pagination.') }
  // In id order, so a cursor is just the last id; the page is sorted by name below.
  let query = adminDb.collection('businesses').orderBy('__name__')
  if (page.cursor) query = query.startAfter(page.cursor.id)
  const fetched = await query.limit(page.limit + 1).get()
  const hasMore = fetched.docs.length > page.limit
  const businessDocs = fetched.docs.slice(0, page.limit)
  const businessesSnap = { docs: businessDocs.sort((a, b) => String(a.data().businessName ?? '').localeCompare(String(b.data().businessName ?? ''))) }

  // Active perks per business: only this page's businesses' offers, 30 ids per query and only the
  // four fields the count needs (not every offer in the catalog).
  const activeCounts = new Map<string, number>()
  const offerPages = await Promise.all(chunked(businessDocs.map((d) => d.id), IN_QUERY_LIMIT).map((ids) =>
    adminDb.collection('offers').where('businessId', 'in', ids).select('businessId', 'totalQuantity', 'claimedCount', 'expiryDate').get()))
  for (const doc of offerPages.flatMap((snap) => snap.docs)) {
    const o = doc.data()
    const active = isOfferActive({
      totalQuantity: typeof o.totalQuantity === 'number' ? o.totalQuantity : null,
      claimedCount: Number(o.claimedCount) || 0,
      expiryDate: o.expiryDate instanceof Timestamp ? o.expiryDate.toDate() : null,
    })
    if (active) activeCounts.set(o.businessId, (activeCounts.get(o.businessId) ?? 0) + 1)
  }

  const businesses = businessesSnap.docs.map((doc) => ({
    uid: doc.id,
    businessName: doc.data().businessName ?? '',
    translations: parseBusinessTranslations(doc.data().translations),
    businessId: doc.data().businessId ?? '',
    category: doc.data().category ?? '',
    location: doc.data().location ?? '',
    isChain: doc.data().isChain === true,
    address: parseGeoAddress(doc.data().address),
    logoUrl: typeof doc.data().logoUrl === 'string' ? doc.data().logoUrl : '',
    phone: typeof doc.data().phone === 'string' ? doc.data().phone : '',
    email: doc.data().email ?? '',
    // Agreed terms (lib/merchants/terms.ts); null until the merchant has onboarded or an admin sets them.
    commissionRate: isCommissionRate(doc.data().commissionRate) ? doc.data().commissionRate : null,
    paymentTerms: isPaymentTerms(doc.data().paymentTerms) ? doc.data().paymentTerms : null,
    activePerkCount: activeCounts.get(doc.id) ?? 0,
    redeemedTotal: Number(doc.data().voucherStats?.redeemedTotal) || 0,
    createdAt: doc.data().createdAt instanceof Timestamp ? doc.data().createdAt.toDate().toISOString() : null,
  }))
  return NextResponse.json({ businesses, nextCursor: adminNextCursor(hasMore, businessDocs.at(-1)?.id, scope) })
}

export async function POST(request: Request) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError
  const adminAuth = getAdminAuth()
  const adminDb = getAdminDb()

  const body = (await request.json().catch(() => null)) as RequestBody | null
  if (!body?.business || !body?.offer) return badRequest('Missing business or offer data.')
  const { business, offer } = body

  const isChain = business.isChain === true
  // A chain's location is its headquarters and may be left empty.
  const requiredBusinessFields: (keyof RequestBody['business'])[] = [
    'businessName', 'businessId', 'category', ...(isChain ? [] : ['location' as const]), 'loginEmail', 'loginPassword',
  ]
  for (const field of requiredBusinessFields) {
    if (!business[field] || typeof business[field] !== 'string') return badRequest(`Missing business.${field}.`)
  }
  if (isChain && business.location !== undefined && typeof business.location !== 'string') return badRequest('business.location must be text.')
  if (!/^\S+@\S+\.\S+$/.test(business.loginEmail)) return badRequest('Invalid login email.')
  if (business.loginPassword.length < 6) return badRequest('Login password must be at least 6 characters.')

  if (!offer.title || typeof offer.title !== 'string') return badRequest('Missing offer.title.')
  if (offer.totalQuantity !== null && (!Number.isInteger(offer.totalQuantity) || offer.totalQuantity < 1)) {
    return badRequest('offer.totalQuantity must be a positive integer or null.')
  }
  const priceError = validateOfferPrices(Number(offer.originalPrice), Number(offer.offerPrice))
  if (priceError) return badRequest(priceError)
  const imageUrl = normalizeImageUrl(typeof offer.imageUrl === 'string' ? offer.imageUrl : '')
  if (imageUrl && !isValidImageUrl(imageUrl)) return badRequest('offer.imageUrl must be a valid http(s) URL.')
  const imageProblem = imageUrl ? imageUrlProblem(imageUrl) : null
  if (imageProblem) return badRequest(`offer.imageUrl: ${imageProblem}`)
  const voucherTerms = parseOfferVoucherTerms(offer)
  if (!voucherTerms.ok) return badRequest(voucherTerms.error)
  const redemption = parseOfferRedemption(offer)
  if (!redemption.ok) return badRequest(redemption.error)
  // The first offer of a chain is nationwide unless the admin says otherwise; its stores narrow it (lib/offers/perkScope.ts).
  // Checked here, before the login exists, with a stand-in id; the real one is set below.
  const scopeInput = {
    fulfillmentType: 'direct_merchant' as const,
    isNationwide: offer.isNationwide === undefined ? isChain : offer.isNationwide === true,
    participatingChains: offer.participatingChains,
    participatingPlaces: offer.participatingPlaces,
  }
  const scopeCheck = parsePerkScopeFields({ ...scopeInput, businessId: 'pending' })
  if (!scopeCheck.ok) return badRequest(scopeCheck.error)
  const address = business.address === undefined || business.address === null ? null : parseGeoAddress(business.address)
  if (business.address && !address) return badRequest('business.address is not a valid place.')
  const overrides = parseTranslationOverrides(body.translationOverrides)
  if (!overrides.ok) return badRequest(overrides.error)
  const nameOverrides = parseBusinessNameOverrides(body.businessNameOverrides)
  if (!nameOverrides.ok) return badRequest(nameOverrides.error)
  const logo = parseLogoUrl(business.logoUrl)
  if (!logo.ok) return badRequest(logo.error)
  const phone = parseBusinessPhone(business.phone)
  if (!phone.ok) return badRequest(phone.error)

  const duplicate = await adminDb.collection('businesses').where('businessId', '==', business.businessId).limit(1).get()
  if (!duplicate.empty) {
    return NextResponse.json({ error: 'A business with this ח.פ already exists.' }, { status: 409 })
  }

  let uid: string
  try {
    const userRecord = await adminAuth.createUser({
      email: business.loginEmail,
      password: business.loginPassword,
    })
    uid = userRecord.uid
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code
    if (code === 'auth/email-already-exists') {
      return NextResponse.json({ error: 'A business login already uses this email.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Failed to create the business login.' }, { status: 500 })
  }

  // Translated before anything is written, so a slow Translation call can't leave a half-created business.
  const [translated, nameTranslated] = await Promise.all([
    translationsForSave(offerTextSource(offer, voucherTerms, redemption), null, overrides.overrides),
    businessTranslationsForSave(business.businessName, null, nameOverrides.overrides),
  ])
  if (!translated.ok || !nameTranslated.ok) {
    await adminAuth.deleteUser(uid)
    return badRequest(!translated.ok ? translated.error : !nameTranslated.ok ? nameTranslated.error : 'Invalid translations.')
  }

  const location = typeof business.location === 'string' ? business.location : ''
  const businessDoc = { location, ...(address ? { address } : {}), ...(isChain ? { isChain: true } : {}) }
  const scope = parsePerkScopeFields({ ...scopeInput, businessId: uid })
  const offerRef = adminDb.collection('offers').doc()
  try {
    const batch = adminDb.batch()
    batch.set(adminDb.collection('businesses').doc(uid), {
      businessName: business.businessName,
      businessId: business.businessId,
      translations: nameTranslated.translations,
      category: business.category,
      ...businessDoc,
      ...(logo.logoUrl ? { logoUrl: logo.logoUrl } : {}),
      ...(phone.phone ? { phone: phone.phone } : {}),
      email: business.loginEmail,
      voucherStats: { active: 0, redeemedTotal: 0, redeemedThisMonth: 0 },
    })
    batch.set(offerRef, {
      ...(scope.ok ? scope.fields : {}),
      fulfillmentType: 'direct_merchant',
      businessId: uid,
      businessName: business.businessName,
      businessTranslations: nameTranslated.translations,
      ...offerPlaceFields(businessDoc),
      businessLogoUrl: logo.logoUrl,
      imageUrl,
      title: offer.title,
      description: offer.description,
      originalPrice: offer.originalPrice,
      offerPrice: offer.offerPrice,
      category: business.category,
      createdAt: Timestamp.now(),
      isBestseller: !!offer.isBestseller,
      expiryDate: offer.expiryDate ? Timestamp.fromDate(endOfIsraelDay(offer.expiryDate)) : null,
      totalQuantity: offer.totalQuantity,
      claimedCount: 0,
      validityDays: voucherTerms.validityDays,
      redemptionTerms: voucherTerms.redemptionTerms,
      redemptionMethod: redemption.redemptionMethod,
      redemptionInstructions: redemption.redemptionInstructions,
      translations: translated.translations,
    })
    await batch.commit()
  } catch {
    await adminAuth.deleteUser(uid)
    return NextResponse.json({ error: 'Failed to create the business and offer records.' }, { status: 500 })
  }
  revalidateGuestHome()

  return NextResponse.json({
    uid,
    offerId: offerRef.id,
    offerTitle: offer.title,
    businessName: business.businessName,
    loginEmail: business.loginEmail,
    loginPassword: business.loginPassword,
    translationWarning: [nameTranslated.warning, translated.warning].filter(Boolean).join(' ') || null,
  })
}
