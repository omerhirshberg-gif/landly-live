import 'server-only'
import { SUPPORT_EMAIL } from '@/lib/config'
import type { FulfillmentType } from '@/lib/inventory/types'
import { translations, type Lang } from '@/lib/i18n/translations'
import { sendBrandedEmail } from './brandedEmail'
import { sendToTeamInbox } from './teamInboxEmail'
import { multiLine, singleLine } from './formFields'

// A member's cancellation request (app/api/vouchers/[voucherId]/cancel-request): the team inbox gets what it needs to
// check the voucher and refund by hand, and the member gets an acknowledgement. No voucher code goes in either.

export interface CancellationRequestEmail {
  uid: string
  voucherId: string
  orderNumber: string | null
  memberEmail: string
  businessName: string
  offerTitle: string
  amountAgorot: number
  purchasedAt: Date
  /** The member declared the 4-month right (§14ג1); proof may be asked for. */
  extended: boolean
  type: FulfillmentType
  reason: string
  lang: Lang
  requestedAt: Date
}

const israelTime = (date: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', dateStyle: 'medium', timeStyle: 'short' }).format(date)

export async function sendCancellationRequestToTeam(req: CancellationRequestEmail): Promise<void> {
  const email = singleLine(req.memberEmail)
  await sendToTeamInbox({
    subject: `[GoLandly Cancellation Request] ${req.orderNumber ?? req.voucherId} (${email})`,
    heading: 'Cancellation / refund request',
    rows: [
      { label: 'Order', value: req.orderNumber ?? '(no number)' },
      { label: 'Voucher ID', value: req.voucherId },
      { label: 'UID', value: req.uid },
      { label: 'Email', value: email, href: `mailto:${email}` },
      { label: 'Voucher type', value: req.type === 'raayonit_pool' ? 'Raayonit Super Tav (multi-chain code)' : 'Direct merchant (single business)' },
      { label: 'Business', value: singleLine(req.businessName) },
      { label: 'Offer', value: singleLine(req.offerTitle) },
      { label: 'Paid', value: `ILS ${(req.amountAgorot / 100).toFixed(2)}` },
      { label: 'Purchased', value: israelTime(req.purchasedAt) },
      { label: 'Requested', value: israelTime(req.requestedAt) },
      { label: 'Window', value: req.extended ? '4-month right declared (check eligibility)' : 'Within 14 days' },
      { label: 'Site language', value: req.lang },
      { label: 'To do', value: req.type === 'raayonit_pool'
        ? 'Ask Raayonit to confirm the code is unused (GoLandly cannot see its balance) and to void it. Refund through Tranzila, then approve on Admin > Cancellations with the Tranzila reference.'
        : 'Ask the business to confirm the voucher was not redeemed. Refund through Tranzila, then approve on Admin > Cancellations with the Tranzila reference; this keeps it out of the merchant payout.' },
      { label: 'Meanwhile', value: 'The member cannot see the code or mark it used while the request is pending.' },
    ],
    message: multiLine(req.reason) || '(no reason given)',
    replyName: email,
    source: 'the GoLandly cancel order form',
    replyTo: email,
  }, { idempotencyKey: `cancel-request-${req.voucherId}-${req.requestedAt.getTime()}` })
}

export async function sendCancellationAcknowledgement(req: CancellationRequestEmail, origin: string): Promise<void> {
  const t = translations[req.lang]
  await sendBrandedEmail({
    to: req.memberEmail,
    lang: req.lang,
    origin,
    subject: t.cancelEmail_subject,
    heading: t.cancelEmail_subject,
    body: `${t.cancelEmail_body} ${t.success_order_number_label}: ${req.orderNumber ?? req.voucherId}`,
    buttonLabel: t.orderEmail_button,
    buttonLink: `${origin}/member/vouchers/${encodeURIComponent(req.voucherId)}`,
    footnote: SUPPORT_EMAIL,
  })
}
