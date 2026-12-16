import { TERMS_VERSION } from '@/lib/legal/termsVersion'
import 'server-only'
import { type DocumentData, Firestore, Timestamp } from 'firebase-admin/firestore'
import { isOfferActive } from '@/lib/admin/offerStatus'
import { amountInAgorot, isDocumentId, PaymentError, RaayonitUnavailableError } from './paymentValidation'
import { normalizeRedemptionTerms, normalizeValidityDays } from './voucherTerms'
import { normalizeRedemptionInstructions, normalizeRedemptionMethod } from '../offers/redemption'
import { belongsToBusiness, frozenNationwide, frozenPerkScope } from '@/lib/offers/perkScope'
import { parseFulfillmentType } from '../inventory/types'
import { parseFrozenTerms } from '../merchants/terms'
import { isBusinessUnavailable } from '../offers/availability'
import { relocateBundledImage } from '../offers/imageUrl'
import { findVariant, orderIdFor, parseVariants } from '../offers/variants'
import { isRaayonitBrandCard } from '../offers/raayonitGate'
import { getRaayonitDisplayEnabled, isRaayonitComingSoonEnabled } from '../flags/featureFlags.server'
import { countMemberHolds, MAX_HOLDS_PER_MEMBER, releaseReservation, reserveForCheckout } from '../inventory/ledger/stock'
import { mergeOrderInternal, orderInternalRef } from './orderInternal'
import { ensureSandboxDemoStock } from './sandboxDemoStock'
import { resolveLedgerProduct, type LedgerProduct } from '../inventory/ledger/prepareSale'
import { checkRaayonitVelocity } from './raayonitVelocity'

/** How long an archived (superseded) sandbox order is kept before the TTL policy removes it. */
export const SUPERSEDED_ORDER_TTL_DAYS = 180

// Never paid and never issued a voucher: the only orders a sandbox may replace.
function isUnpaid(order: DocumentData, uid: string, offerId: string): boolean {
  return (order.status === 'pending' || order.status === 'failed')
    && order.userId === uid && order.offerId === offerId
    && order.paidAt === null && order.voucherId === null
}

// Same member, offer and terminal, still pending and untouched by any payment.
function isRestartable(order: DocumentData, uid: string, offerId: string, terminal: string): boolean {
  return order.status === 'pending' && order.userId === uid && order.offerId === offerId
    && order.terminal === terminal && order.currency === 'ILS'
    && order.tranzilaTxnId === null && order.paidAt === null && order.voucherId === null
    && (!belongsToBusiness(order) || isDocumentId(order.businessId)) && order.createdAt instanceof Timestamp
}

// A reload of this exact pending order: same member, offer, terminal, consistent price.
function isResumable(order: DocumentData, uid: string, offerId: string, terminal: string): boolean {
  if (!isRestartable(order, uid, offerId, terminal)) return false
  try {
    return amountInAgorot(order.amount) === order.amountAgorot
  } catch {
    return false
  }
}

/** A stored pre-discount price, or null when there's none worth showing. */
function originalPriceOf(value: unknown, amount: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > amount ? value : null
}

// The order freezes everything checkout shows (price, original price, voucher
// validity, redemption terms), so what the member agreed to is what the
// webhook issues even if the offer is edited meanwhile. `acceptTerms` comes
// from the Pay button, after the Terms/Refund checkbox: it stamps
// termsAcceptedAt once on the pending order and changes nothing else.
//
// `sandbox` is passed only for local dev sandbox orders (lib/payments/devSandbox.ts):
// an unpaid order that can't be resumed (a declined test payment, an older
// sandbox terminal), or any unpaid order when `restart` is set, is archived to
// supersededOrders and replaced. Without it, nothing is ever reopened.
const stringOrEmpty = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
// A frozen picture link: a dev-seeded localhost link is stored root-relative, so any site or device can load it.
const frozenImage = (value: unknown): string => relocateBundledImage(stringOrEmpty(value))

export async function initiateOrder(
  db: Firestore,
  uid: string,
  offerId: string,
  terminal: string,
  { acceptTerms = false, sandbox, variantPoolId = null, slot = null }: {
    acceptTerms?: boolean; sandbox?: { restart: boolean }; variantPoolId?: string | null
    /** The order a repeatable voucher's checkout works on (lib/payments/checkoutSlot.ts). Without it: one order per member, offer and value. */
    slot?: { orderId: string; purchaseId: string | null } | null
  } = {}
) {
  const orderId = slot?.orderId ?? orderIdFor(uid, offerId, variantPoolId)
  if (!isDocumentId(uid) || !isDocumentId(offerId) || !isDocumentId(orderId) || (variantPoolId !== null && !isDocumentId(variantPoolId))) {
    throw new PaymentError('Invalid offer or user ID.', 400)
  }
  const orderRef = db.collection('orders').doc(orderId)
  const voucherRef = db.collection('vouchers').doc(orderRef.id)
  const offerRef = db.collection('offers').doc(offerId)

  // A ledger product holds its code for the buyer for 15 minutes (IN_STOCK -> RESERVED) before the order exists, so two
  // checkouts can never be promised the same code. The same order asking again gets the same reservation. Released on any failure.
  const offerPreview = (await offerRef.get()).data()
  // The admin switch is off: no Raayonit checkout is opened, resumed or given a new Handshake. Settlement of a payment already made
  // (confirm, webhook) does not come through here. An order whose offer has since been deleted is recognised by its own frozen type.
  if ((offerPreview ?? (await orderRef.get()).data())?.fulfillmentType === 'raayonit_pool' && !await getRaayonitDisplayEnabled(db)) throw new RaayonitUnavailableError()
  // Launch-pending mode: Raayonit is shown but not sold yet, whatever stock there is. Refused before any code is reserved.
  if (offerPreview?.fulfillmentType === 'raayonit_pool' && await isRaayonitComingSoonEnabled()) throw new PaymentError('Raayonit cards are not available yet.', 503)
  // Dev sandbox only: an empty Raayonit stock (a value with no uploaded codes) gets a few fake RAAYONIT-DEMO codes, so a test purchase can complete.
  if (sandbox) await ensureSandboxDemoStock(db, offerPreview, variantPoolId)
  const product: LedgerProduct | null = await resolveLedgerProduct(db, offerPreview, variantPoolId)
  let reservation: Awaited<ReturnType<typeof reserveForCheckout>> | null = null
  if (product && product.mode === 'stock') {
    // Cheap refusals first, so a request the transaction would reject anyway never takes a code off the shelf.
    if (!offerPreview || offerPreview.published === false) throw new PaymentError('This offer is no longer available.')
    const [customerBusiness, claimed] = await Promise.all([db.collection('businesses').doc(uid).get(), voucherRef.get()])
    if (customerBusiness.exists) throw new PaymentError('Business accounts cannot purchase customer offers.', 403)
    if (claimed.exists) throw new PaymentError("You've already claimed this offer.")
    // One member can't pin the stock: a few live holds at once (this order's own hold is renewed, not counted).
    if (await countMemberHolds(db, uid, orderRef.id) >= MAX_HOLDS_PER_MEMBER) {
      throw new PaymentError('Finish or cancel your open checkouts before starting another.', 429)
    }
    reservation = await reserveForCheckout(db, product.productId, orderRef.id)
  }
  try {
  const internalRef = orderInternalRef(db, orderRef.id)
  return await db.runTransaction(async (tx) => {
    // The offer is NOT read through the transaction: that would lock it against every settlement of the same offer
    // (claimOfferForOrder writes it), so a busy offer's checkouts and payments would queue on one document. The copy read above is
    // enough to price and freeze this order; claimOfferForOrder re-reads the offer inside the settlement transaction, which is the
    // authoritative check of stock, expiry and consistency before any code is issued.
    const offerSnap = { exists: offerPreview !== undefined, data: () => offerPreview }
    const [orderSnap, voucherSnap, customerBusinessSnap, internalSnap, legacyVoucherSnap] = await Promise.all([
      tx.get(orderRef), tx.get(voucherRef), tx.get(db.collection('businesses').doc(uid)), tx.get(internalRef),
      variantPoolId && !slot ? tx.get(db.collection('vouchers').doc(orderIdFor(uid, offerId))) : Promise.resolve(null),
    ])
    if (customerBusinessSnap.exists) throw new PaymentError('Business accounts cannot purchase customer offers.', 403)
    if (voucherSnap.exists) throw new PaymentError("You've already claimed this offer.")
    // A legacy `${uid}_${offerId}` voucher already covers the offer's default pool.
    if (variantPoolId && legacyVoucherSnap?.exists && offerSnap.data()?.poolId === variantPoolId) throw new PaymentError("You've already claimed this offer.")
    // Every read of the guard happens here; its write (recording a Pay attempt) follows the last read of whichever branch runs.
    const recordAttempt = offerPreview?.fulfillmentType === 'raayonit_pool' ? await checkRaayonitVelocity(db, tx, uid, orderRef.id) : null
    const existing = orderSnap.exists ? orderSnap.data()! : null
    const superseded = existing && sandbox && isUnpaid(existing, uid, offerId)
      && (sandbox.restart || !isResumable(existing, uid, offerId, terminal))
      ? existing : null
    if (existing && !superseded) {
      const order = existing
      if (!isRestartable(order, uid, offerId, terminal)) {
        throw new PaymentError('Existing order cannot be restarted; reconciliation is required.')
      }
      if (amountInAgorot(order.amount) !== order.amountAgorot) {
        throw new PaymentError('Existing order has inconsistent pricing; reconciliation is required.')
      }
      // Orders created before validity/terms were frozen read them from the offer.
      const legacyOffer = offerSnap.exists ? offerSnap.data()! : {}
      const termsAccepted = order.termsAcceptedAt instanceof Timestamp
      if (acceptTerms) recordAttempt?.()
      if (acceptTerms && !termsAccepted) tx.update(orderRef, { termsAcceptedAt: Timestamp.now(), termsVersion: TERMS_VERSION })
      // A reload after the 15 minutes may hold a different code now: the order follows it.
      // Held on the server-only internal document. A legacy order (fields still on the order itself) is carried over whole,
      // so the internal document never holds less than the order did.
      const held = mergeOrderInternal(order, internalSnap.data())
      if (reservation && held.reservedVoucherId !== reservation.voucherId) tx.set(internalRef, { ...held, reservedVoucherId: reservation.voucherId })
      // A reload is an idempotent read, never a new payment attempt or reprice.
      return {
        orderId: orderRef.id, amount: order.amount, currency: 'ILS' as const,
        originalPrice: originalPriceOf(order.originalPrice, order.amount),
        offerTitle: order.offerTitle, businessName: order.businessName,
        validityDays: normalizeValidityDays(order.validityDays ?? legacyOffer.validityDays),
        redemptionTerms: normalizeRedemptionTerms(order.redemptionTerms ?? legacyOffer.redemptionTerms),
        translations: order.translations ?? null,
        businessTranslations: order.businessTranslations ?? null,
        // Orders created before the logo was frozen read it from the offer.
        businessLogoUrl: frozenImage(order.businessLogoUrl ?? legacyOffer.businessLogoUrl),
        offerImageUrl: frozenImage(order.offerImageUrl ?? legacyOffer.imageUrl),
        fulfillmentType: order.fulfillmentType ?? legacyOffer.fulfillmentType ?? null,
        termsAccepted: termsAccepted || acceptTerms,
      }
    }
    if (!offerSnap.exists) throw new PaymentError('Offer not found.', 404)
    const offer = offerSnap.data()!
    if ((offer.totalQuantity !== null && (!Number.isInteger(offer.totalQuantity) || offer.totalQuantity < 1))
      || !Number.isInteger(offer.claimedCount) || offer.claimedCount < 0
      || (offer.expiryDate !== null && !(offer.expiryDate instanceof Timestamp))) {
      throw new PaymentError('Offer has invalid availability data.')
    }
    if (offer.published === false) throw new PaymentError('This offer is no longer available.')
    if (!isOfferActive({
      totalQuantity: offer.totalQuantity, claimedCount: offer.claimedCount,
      expiryDate: offer.expiryDate?.toDate() ?? null,
    })) {
      throw new PaymentError('This offer is no longer available.')
    }
    const fulfillmentType = parseFulfillmentType(offer.fulfillmentType)
    // A multi-denomination offer sells the variant the member picked, priced from the offer's own list (never from the client).
    const variants = parseVariants(offer.variants)
    const variant = variants.length > 0 ? findVariant(variants, variantPoolId) : null
    if (variantPoolId && !variant) throw new PaymentError('Unknown voucher value for this offer.', 400)
    if (variants.length > 1 && !variant) throw new PaymentError('Choose a voucher value.', 400)
    const chosenPoolId = variant ? variant.poolId : offer.poolId
    if (fulfillmentType === 'raayonit_pool' && !isDocumentId(chosenPoolId)) throw new PaymentError('Offer has no valid inventory pool.')
    // No stock, no sale: an empty voucher stock is never sold (the order would only fail at settlement).
    if (fulfillmentType === 'raayonit_pool' && !product) {
      const pool = await tx.get(db.collection('couponPools').doc(chosenPoolId))
      if (!pool.exists || pool.data()?.status === 'archived' || pool.data()?.migrating === true || !(Number(pool.data()?.remainingCount) > 0)) throw new PaymentError('This voucher value is out of stock.')
    }
    // Only a local-business perk belongs to a business. A Raayonit perk and a manual multi-chain pass carry
    // their brand instead, so they have no merchant to settle with and never appear in a business's portal or payouts.
    const hasBusiness = belongsToBusiness(offer)
    let terms: ReturnType<typeof parseFrozenTerms> = null
    if (hasBusiness) {
      if (!isDocumentId(offer.businessId)) throw new PaymentError('Offer has no valid business.')
      const business = await tx.get(db.collection('businesses').doc(offer.businessId))
      if (!business.exists) throw new PaymentError('Offer business no longer exists.')
      if (isBusinessUnavailable(business.data(), undefined)) throw new PaymentError('This offer is no longer available.')
      // Frozen with the order: settlement pays on the terms agreed at purchase, never on later edits.
      terms = parseFrozenTerms(business.data())
    }
    const amountAgorot = variant ? variant.priceAgorot : amountInAgorot(offer.offerPrice)
    const amount = amountAgorot / 100
    const originalPrice = originalPriceOf(variant ? variant.faceValueAgorot / 100 : offer.originalPrice, amount)
    const validityDays = normalizeValidityDays(offer.validityDays)
    const redemptionTerms = normalizeRedemptionTerms(offer.redemptionTerms)
    const redemptionMethod = normalizeRedemptionMethod(offer.redemptionMethod)
    const redemptionInstructions = normalizeRedemptionInstructions(offer.redemptionInstructions)
    const now = Timestamp.now()
    const newOrder = {
      userId: uid, offerId,
      ...(slot?.purchaseId ? { purchaseId: slot.purchaseId } : {}),
      ...(hasBusiness ? { businessId: offer.businessId, ...frozenNationwide(offer) } : frozenPerkScope(offer)),
      businessName: offer.businessName ?? '', offerTitle: offer.title ?? '',
      amount, amountAgorot, originalPrice, currency: 'ILS', terminal,
      fulfillmentType, poolId: fulfillmentType === 'raayonit_pool' ? chosenPoolId : null, variant: !!variant,
      // The ledger product this order sells and the code held for it (see lib/inventory/ledger/).
      ...(product ? { inventoryProductId: product.productId } : {}),
      validityDays, redemptionTerms, redemptionMethod, redemptionInstructions,
      // Frozen with the terms, so a later edit or re-translation never changes what was bought.
      translations: offer.translations ?? null,
      // The business's localized name and address, frozen the same way.
      businessTranslations: offer.businessTranslations ?? null,
      businessAddress: offer.address ?? null,
      // The business's logo and the offer's picture as they were at purchase (additive, optional), so the order summary and
      // the confirmation draw the right logo at once, with no second read of the offer.
      businessLogoUrl: frozenImage(offer.businessLogoUrl), offerImageUrl: frozenImage(offer.imageUrl),
      status: 'pending', createdAt: now, termsAcceptedAt: acceptTerms ? now : null, termsVersion: acceptTerms ? TERMS_VERSION : null,
      paidAt: null, tranzilaTxnId: null, voucherId: null,
    }
    // Commission terms, the held code and the place coordinates: never on the member-readable order (lib/payments/orderInternal.ts).
    const internal = {
      commissionRate: terms?.commissionRate ?? null, paymentTerms: terms?.paymentTerms ?? null,
      reservedVoucherId: reservation ? reservation.voucherId : null, businessGeo: offer.geo ?? null,
    }
    if (acceptTerms) recordAttempt?.()
    if (superseded) {
      tx.create(db.collection('supersededOrders').doc(`${orderRef.id}_${now.toMillis()}`), {
        ...superseded, orderId: orderRef.id, status: 'superseded', previousStatus: superseded.status, supersededAt: now,
        // Archived sandbox orders are swept by the TTL policy on expiresAt (firebase.indexes.json).
        expiresAt: Timestamp.fromMillis(now.toMillis() + SUPERSEDED_ORDER_TTL_DAYS * 86_400_000),
      })
      // The order id is reused, so the replacement overwrites rather than merges.
      tx.set(orderRef, newOrder)
    } else {
      tx.create(orderRef, newOrder)
    }
    tx.set(internalRef, internal)
    return {
      orderId: orderRef.id, amount, currency: 'ILS' as const, originalPrice,
      offerTitle: offer.title ?? '', businessName: offer.businessName ?? '',
      validityDays, redemptionTerms, translations: offer.translations ?? null,
      businessTranslations: offer.businessTranslations ?? null,
      businessLogoUrl: frozenImage(offer.businessLogoUrl), offerImageUrl: frozenImage(offer.imageUrl), fulfillmentType,
      termsAccepted: acceptTerms,
    }
  })
  } catch (error) {
    if (reservation) await releaseReservation(db, orderRef.id).catch(() => 0)
    throw error
  }
}
