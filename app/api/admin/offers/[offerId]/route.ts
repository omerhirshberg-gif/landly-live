import { NextResponse } from 'next/server'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { endOfIsraelDay } from '@/lib/admin/expiryDate'
import { revalidateGuestHome } from '@/lib/admin/revalidateHome'
import { isValidImageUrl } from '@/lib/admin/validateImageUrl'
import { validateOfferPrices } from '@/lib/admin/validateOfferPrices'
import { parseOfferVoucherTerms } from '@/lib/payments/voucherTerms'
import { imageUrlProblem, normalizeImageUrl } from '@/lib/offers/imageUrl'
import { parseOfferRedemption } from '@/lib/offers/redemption'
import { getAdminDb } from '@/lib/firebase/admin'
import { belongsToBusiness, parsePerkScopeFields } from '@/lib/offers/perkScope'
import { parseFulfillmentType } from '@/lib/inventory/types'
import { CLAIM_SHARDS, claimShardRef, readShardedClaims } from '@/lib/offers/claimShards'
import { poolPriceProblem, readSharedPoolTerms } from '@/lib/inventory/poolAdmin'
import { businessTranslationsForSave } from '@/lib/translate/translateBusinessOnSave'
import { deleteBannerByUrl } from '@/lib/storage/banners'
import { offerTextSource, translationsForSave } from '@/lib/translate/translateOfferOnSave'

interface PatchBody {
  offer: {
    title: string
    description: string
    originalPrice: number
    offerPrice: number
    imageUrl?: string
    expiryDate: string | null
    totalQuantity: number | null
    isBestseller?: boolean
    isNationwide?: boolean
    participatingChains?: unknown
    participatingPlaces?: unknown
    validityDays?: number
    redemptionTerms?: string
    redemptionMethod?: string
    redemptionInstructions?: string
  }
  /** A perk with no business (Raayonit or a manual multi-chain pass): its issuer's brand and, for a multi-chain pass, the guide. */
  perk?: { brandName?: unknown; universalRedemptionGuide?: unknown }
  /** A Raayonit offer's voucher stock; left out keeps the stored one. */
  poolId?: string
  /** The admin's own translations; a field left out goes back to Cloud Translation. */
  translationOverrides?: unknown
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ offerId: string }> }) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError

  const { offerId } = await params
  const ref = getAdminDb().collection('offers').doc(offerId)
  const snap = await ref.get()
  if (!snap.exists) {
    return NextResponse.json({ error: 'Offer not found.' }, { status: 404 })
  }
  await ref.delete()
  revalidateGuestHome()
  // Vouchers keep only the title and terms, never the image, so the banner can go.
  await deleteBannerByUrl(snap.data()?.imageUrl)
  return NextResponse.json({ deleted: true })
}

// Never touches claimedCount, businessId, businessName, location, geo, city, category, or
// createdAt — those are either denormalized from the business, immutable, or
// (for category/business reassignment) a separate, more sensitive operation
// not supported by this form.
export async function PATCH(request: Request, { params }: { params: Promise<{ offerId: string }> }) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError

  const { offerId } = await params
  const body = (await request.json().catch(() => null)) as PatchBody | null
  if (!body?.offer) return badRequest('Missing offer data.')
  const { offer } = body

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

  const ref = getAdminDb().collection('offers').doc(offerId)
  const snap = await ref.get()
  if (!snap.exists) {
    return NextResponse.json({ error: 'Offer not found.' }, { status: 404 })
  }
  // An unlimited offer counts its claims in shards (lib/offers/claimShards.ts). Giving it a limit folds them into claimedCount, which a
  // limited offer's stock check reads, so the limit starts from what was really sold.
  const introducingLimit = snap.data()?.totalQuantity == null && offer.totalQuantity !== null
  const shardedClaims = introducingLimit ? (await readShardedClaims(getAdminDb(), [offerId])).get(offerId) ?? 0 : 0
  const claimedCount = (Number(snap.data()?.claimedCount) || 0) + shardedClaims
  if (offer.totalQuantity !== null && offer.totalQuantity < claimedCount) {
    return badRequest(`offer.totalQuantity can't be less than the ${claimedCount} claim(s) this offer already has.`)
  }
  // Which stores honour the offer, and for a perk with no business its brand and guide, are editable; its
  // fulfillment, scope and business never change here.
  const stored = snap.data() ?? {}
  const raayonit = parseFulfillmentType(stored.fulfillmentType) === 'raayonit_pool'
  const noBusiness = !belongsToBusiness(stored)
  const multiChain = stored.perkScope === 'multi_chain'
  const brandEdited = noBusiness && body.perk?.brandName !== undefined
  const guideEdited = noBusiness && multiChain && body.perk?.universalRedemptionGuide !== undefined
  // A Raayonit offer keeps selling exactly what its stock holds; the admin may point it at another stock of the same terms.
  let poolId: string | null = null
  if (raayonit) {
    const wanted = typeof body.poolId === 'string' && body.poolId ? body.poolId : stored.poolId
    const terms = await readSharedPoolTerms(getAdminDb(), wanted)
    if (!terms) return badRequest('Choose a voucher stock for this offer.')
    const mismatch = poolPriceProblem(terms, offer.originalPrice, offer.offerPrice)
    if (mismatch) return badRequest(mismatch)
    poolId = wanted
  }
  const scope = parsePerkScopeFields({
    fulfillmentType: raayonit ? 'raayonit_pool' : 'direct_merchant',
    perkScope: stored.perkScope,
    businessId: noBusiness ? undefined : stored.businessId,
    brandName: noBusiness ? (brandEdited ? body.perk!.brandName : stored.brandName) : undefined,
    universalRedemptionGuide: noBusiness && multiChain ? (guideEdited ? body.perk!.universalRedemptionGuide : stored.universalRedemptionGuide) : undefined,
    isNationwide: noBusiness ? true : offer.isNationwide === true,
    // A request that leaves the list out keeps what is stored.
    participatingChains: offer.participatingChains === undefined ? stored.participatingChains : offer.participatingChains,
    participatingPlaces: offer.participatingChains === undefined && offer.participatingPlaces === undefined ? stored.participatingPlaces : offer.participatingPlaces,
  })
  if (!scope.ok) return badRequest(scope.error)
  const translated = await translationsForSave(offerTextSource(offer, voucherTerms, redemption), snap.data()?.translations, body.translationOverrides)
  if (!translated.ok) return badRequest(translated.error)
  // The issuer's name in the other languages (when written in Hebrew letters), kept in step with the name shown on the offer.
  const brandTranslations = brandEdited ? await businessTranslationsForSave(scope.fields.brandName!, stored.businessTranslations, undefined) : null

  await ref.update({
    title: offer.title,
    description: offer.description,
    originalPrice: offer.originalPrice,
    offerPrice: offer.offerPrice,
    imageUrl,
    expiryDate: offer.expiryDate ? Timestamp.fromDate(endOfIsraelDay(offer.expiryDate)) : null,
    totalQuantity: raayonit ? null : offer.totalQuantity,
    ...(introducingLimit && !raayonit ? { claimedCount } : {}),
    ...(poolId ? { poolId } : {}),
    isBestseller: !!offer.isBestseller,
    // A Raayonit perk is always multi-branch; only a local-business offer takes the switch.
    ...(noBusiness ? {} : { isNationwide: scope.fields.isNationwide }),
    ...(brandEdited ? { brandName: scope.fields.brandName, businessName: scope.fields.brandName, businessTranslations: brandTranslations?.ok ? brandTranslations.translations : null } : {}),
    ...(guideEdited ? { universalRedemptionGuide: scope.fields.universalRedemptionGuide ?? FieldValue.delete() } : {}),
    ...(offer.participatingChains === undefined && offer.participatingPlaces === undefined ? {} : {
      participatingChains: scope.fields.participatingChains ?? FieldValue.delete(),
      participatingPlaces: scope.fields.participatingPlaces ?? FieldValue.delete(),
      chainsCount: scope.fields.chainsCount ?? FieldValue.delete(),
    }),
    // Orders already created keep the terms they were shown (see initiateOrder).
    validityDays: voucherTerms.validityDays,
    redemptionTerms: voucherTerms.redemptionTerms,
    redemptionMethod: redemption.redemptionMethod,
    redemptionInstructions: redemption.redemptionInstructions,
    translations: translated.translations,
  })
  if (introducingLimit && !raayonit && shardedClaims > 0) {
    // The shards now live in claimedCount; clearing them keeps a later switch back to unlimited from counting them twice.
    await Promise.all(Array.from({ length: CLAIM_SHARDS }, (_, shard) => claimShardRef(getAdminDb(), offerId, shard).delete()))
  }
  revalidateGuestHome()
  // A replaced upload is never shown again (orders and vouchers don't copy images).
  const previousImageUrl = snap.data()?.imageUrl
  if (typeof previousImageUrl === 'string' && previousImageUrl !== imageUrl) await deleteBannerByUrl(previousImageUrl)

  return NextResponse.json({ updated: true, translationWarning: translated.warning })
}
