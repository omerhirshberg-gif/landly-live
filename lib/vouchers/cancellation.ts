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
  expiresAt: Date | null
  amountAgorot?: number | null
  redeemedAgorot?: number | null
}

/** 'standard': inside the 14 days. 'extended': only under the 4-month right. null: not cancellable here. */
export type CancellationWindow = 'standard' | 'extended' | null

/**
 * The statutory period `atMs` falls in for a purchase made at `takenAtMs`, in Israeli calendar days: the whole of
 * day 14 is inside the standard window, and the whole of the last day of the 4 months inside the extended one.
 */
export function cancellationPeriod(takenAtMs: number, atMs: number): CancellationWindow {
  if (atMs <= addDaysEndOfIsraelDayMs(takenAtMs, CANCELLATION_WINDOW_DAYS)) return 'standard'
  return atMs <= addMonthsEndOfIsraelDayMs(takenAtMs, EXTENDED_CANCELLATION_MONTHS) ? 'extended' : null
}

export function cancellationWindow(voucher: CancellableVoucher, nowMs: number): CancellationWindow {
  if (voucherDisplayState(voucher, nowMs) !== 'active') return null
  // Nothing paid, or partly used: nothing to cancel here.
  if (!voucher.takenAt || !voucher.amountAgorot || voucher.redeemedAgorot) return null
  return cancellationPeriod(voucher.takenAt.getTime(), nowMs)
}
