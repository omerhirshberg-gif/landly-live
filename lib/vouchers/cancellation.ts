import { addDaysEndOfIsraelDayMs, addMonthsEndOfIsraelDayMs, CANCELLATION_WINDOW_DAYS } from '../payments/voucherTerms'
import { voucherDisplayState, type VoucherStatus } from './status'

// Who may ask to cancel a voucher from the website or the app (Consumer Protection Law §14ג / §14ג1). Pure, so the
// screens and app/api/vouchers/[voucherId]/cancel-request decide the same way. A request is only a request: the team
// checks the voucher and refunds by hand.

/** The longer window for people aged 65+, people with a disability and new immigrants (§14ג1). */
export const EXTENDED_CANCELLATION_MONTHS = 4

export interface CancellableVoucher {
  status: VoucherStatus
  takenAt: Date | null
  /** When the written disclosure was sent (orders/{id}.disclosureEmailSentAt); absent on older vouchers. */
  disclosureSentAt?: Date | null
  expiresAt: Date | null
  amountAgorot?: number | null
  redeemedAgorot?: number | null
}

/** 'standard': inside the 14 days. 'extended': only under the 4-month right. null: not cancellable here. */
export type CancellationWindow = 'standard' | 'extended' | null

/**
 * When the statutory periods start: the later of the purchase and the written disclosure (the order confirmation
 * email). With no disclosure on record (older orders, a failed send), the purchase.
 */
export function cancellationStartMs(takenAtMs: number, disclosureSentAtMs?: number | null): number {
  return Math.max(takenAtMs, disclosureSentAtMs ?? takenAtMs)
}

/**
 * The statutory period `atMs` falls in for a period starting at `startMs` (cancellationStartMs), in Israeli calendar days: the whole of
 * day 14 is inside the standard window, and the whole of the last day of the 4 months inside the extended one.
 */
export function cancellationPeriod(startMs: number, atMs: number): CancellationWindow {
  if (atMs <= addDaysEndOfIsraelDayMs(startMs, CANCELLATION_WINDOW_DAYS)) return 'standard'
  return atMs <= addMonthsEndOfIsraelDayMs(startMs, EXTENDED_CANCELLATION_MONTHS) ? 'extended' : null
}

export function cancellationWindow(voucher: CancellableVoucher, nowMs: number): CancellationWindow {
  if (voucherDisplayState(voucher, nowMs) !== 'active') return null
  // Nothing paid, or partly used: nothing to cancel here.
  if (!voucher.takenAt || !voucher.amountAgorot || voucher.redeemedAgorot) return null
  return cancellationPeriod(cancellationStartMs(voucher.takenAt.getTime(), voucher.disclosureSentAt?.getTime()), nowMs)
}
