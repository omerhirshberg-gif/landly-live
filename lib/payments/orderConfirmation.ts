import 'server-only'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'next/server'
import { FieldValue, type Firestore, Timestamp } from 'firebase-admin/firestore'
import { getAdminAuth } from '@/lib/firebase/admin'
import { applicationOrigin, isValidLang } from '@/lib/auth/requestContext'
import { EmailProviderError, emailConfigProblem, renderBrandedEmail } from '@/lib/email/brandedEmail'
import { parseIssuer, RAAYONIT_LOGO_PATH } from '@/lib/payments/issuer'
import { buildOrderConfirmationEmail, sendOrderConfirmationEmail, type OrderConfirmationDetails } from '@/lib/email/sendOrderConfirmationEmail'
import { localizedBusinessName, parseBusinessTranslations } from '@/lib/business/businessText'
import { localizeText } from '@/lib/i18n/contentTranslation'
import { isRaayonitMultiChain } from '@/lib/offers/multiChainNote'
import { isRaayonitDisplayEnabled } from '@/lib/flags/featureFlags.server'
import { resolveVoucherValue } from '@/lib/vouchers/voucherValue'
import { normalizeImageUrl } from '@/lib/offers/imageUrl'
import { parseOfferTranslations } from '@/lib/offers/offerText'
import { normalizeDisplayOrderNumber } from './orderNumber'
import { isDocumentId } from './paymentValidation'
import { notifyVoucherReady } from '@/lib/push/events.server'

/** Where local dev writes order emails it can't send (no Resend credentials). */
export const EMAIL_PREVIEW_DIR = join(tmpdir(), 'landly-email-previews')

// Called by the settlement routes once claimOfferForOrder has freshly marked an
// order paid -- never from inside the transaction, which Firestore may retry,
// and never for a replay (alreadyProcessed), so a Tranzila retry doesn't email
// twice. `after` sends once the response is out; Vercel keeps the function
// alive until it finishes. The payment is committed by now, so scheduling must
// never fail the response: outside a request scope (where `after` throws) the
// send just starts in the background.
export function scheduleOrderConfirmation(db: Firestore, orderId: string): void {
  // The "voucher ready" push goes with the email, and neither waits for or fails the other.
  const notify = () => Promise.all([sendOrderConfirmation(db, orderId), notifyVoucherReady(db, orderId)]).then(() => undefined)
  try {
    after(notify)
  } catch {
    void notify()
  }
}

// Emails the member their confirmation. Never throws: the payment is already
// settled, so a failure is only logged (order id, no address or card data).
export async function sendOrderConfirmation(db: Firestore, orderId: string): Promise<void> {
  try {
    const order = (await db.collection('orders').doc(orderId).get()).data()
    if (!order || order.status !== 'paid' || !isDocumentId(order.voucherId)
      || !isDocumentId(order.userId) || !isDocumentId(order.offerId)) {
      console.error('Order confirmation skipped', { orderId, reason: 'Order is not a settled, paid order' })
      return
    }
    const [user, userSnap, offerSnap, voucherSnap] = await Promise.all([
      getAdminAuth().getUser(order.userId),
      db.collection('users').doc(order.userId).get(),
      db.collection('offers').doc(order.offerId).get(),
      db.collection('vouchers').doc(order.voucherId).get(),
    ])
    if (!user.email) {
      console.error('Order confirmation skipped', { orderId, reason: 'Member has no email address' })
      return
    }
    const preferred = userSnap.data()?.preferredLanguage
    const lang = isValidLang(preferred) ? preferred : 'en'
    const origin = applicationOrigin()
    // Raayonit's attribution and logo appear only once the display flag is on; until then the email says it is a multi-chain voucher.
    const showRaayonit = await isRaayonitDisplayEnabled()
    const rawImage = offerSnap.data()?.imageUrl
    const imageUrl = normalizeImageUrl(typeof rawImage === 'string' ? rawImage : '')
    const details: OrderConfirmationDetails = {
      orderId,
      displayOrderNumber: normalizeDisplayOrderNumber(order.displayOrderNumber),
      paidAt: order.paidAt instanceof Timestamp ? order.paidAt.toDate() : new Date(),
      // The order's frozen copy of the admin's translations, so the email names the perk in the member's language.
      businessName: localizedBusinessName({
        businessName: typeof order.businessName === 'string' ? order.businessName : '',
        businessTranslations: parseBusinessTranslations(order.businessTranslations),
      }, lang).text,
      offerTitle: localizeText(typeof order.offerTitle === 'string' ? order.offerTitle : '', parseOfferTranslations(order.translations), lang, 'title').text,
      // Mail clients only load https images; anything else drops the thumbnail.
      imageUrl: imageUrl.startsWith('https://') ? imageUrl : '',
      amount: order.amount,
      originalPrice: typeof order.originalPrice === 'number' && order.originalPrice > order.amount ? order.originalPrice : null,
      voucherLink: `${origin}/member/vouchers/${encodeURIComponent(order.voucherId)}`,
      // Paid against the voucher's full worth; the voucher's own amounts first, the order's as the legacy fallback.
      value: resolveVoucherValue({
        amountAgorot: voucherSnap.data()?.amountAgorot ?? order.amountAgorot,
        faceValueAgorot: voucherSnap.data()?.faceValueAgorot,
        savingsAgorot: voucherSnap.data()?.savingsAgorot,
        originalPrice: order.originalPrice,
      }),
      raayonitDisplay: showRaayonit,
      expiresAt: voucherSnap.data()?.expiresAt instanceof Timestamp ? voucherSnap.data()!.expiresAt.toDate() : null,
      multiChain: isRaayonitMultiChain({ fulfillmentType: order.fulfillmentType ?? offerSnap.data()?.fulfillmentType, redemptionKind: voucherSnap.data()?.redemptionKind }),
      // Raayonit: the issuer frozen on the voucher, its logo as an absolute link, and the 5-year expiry.
      ...(showRaayonit && parseIssuer(voucherSnap.data()?.issuer)
        ? {
            issuer: parseIssuer(voucherSnap.data()?.issuer),
            issuerLogoUrl: `${origin}${RAAYONIT_LOGO_PATH}`,
            expiresAt: voucherSnap.data()?.expiresAt instanceof Timestamp ? voucherSnap.data()!.expiresAt.toDate() : null,
          }
        : {}),
    }

    const problem = emailConfigProblem()
    if (problem) {
      if (process.env.NODE_ENV === 'production') {
        console.error('Order confirmation not sent', { orderId, reason: problem })
        return
      }
      // Local dev without Resend: keep the purchase flowing and leave the
      // rendered email on disk to open in a browser.
      const email = buildOrderConfirmationEmail(lang, details)
      await mkdir(EMAIL_PREVIEW_DIR, { recursive: true })
      const file = join(EMAIL_PREVIEW_DIR, `order-${orderId}.html`)
      await writeFile(file, renderBrandedEmail({ lang, origin, ...email }), 'utf8')
      console.info(`[email preview] ${problem}; order confirmation not sent`, {
        to: user.email, subject: email.subject, voucherLink: details.voucherLink, preview: file,
      })
      return
    }
    await sendOrderConfirmationEmail({ to: user.email, lang, origin, order: details })
    // When the written disclosure (Consumer Protection Law §14ג(ב)) was handed to the mail provider. The email has
    // gone, so a failed stamp is its own log line, never a failed send. The voucher carries a copy, because the
    // cancellation screens read the voucher, not the order (lib/vouchers/cancellation.ts).
    const stamps = db.batch()
    stamps.update(db.collection('orders').doc(orderId), { disclosureEmailSentAt: FieldValue.serverTimestamp() })
    if (voucherSnap.exists) stamps.update(voucherSnap.ref, { disclosureSentAt: FieldValue.serverTimestamp() })
    await stamps.commit()
      .catch((err: unknown) => console.error('Order disclosure timestamp not saved', { orderId, reason: err instanceof Error ? err.message : 'Unknown error' }))
  } catch (err) {
    console.error('Order confirmation email failed', {
      orderId,
      reason: err instanceof EmailProviderError ? err.code : err instanceof Error ? err.message : 'Unknown error',
    })
  }
}
