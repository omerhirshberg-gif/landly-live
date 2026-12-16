import { describe, expect, it } from 'vitest'
import { formatPrice } from '@/lib/format'
import { cancellationPeriod, cancellationStartMs, cancellationWindow } from '@/lib/vouchers/cancellation'
import { voucherDisplayState } from '@/lib/vouchers/status'
import { splitWalletLists } from '@/lib/vouchers/walletLists'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 14)
const pass = (over: Partial<Parameters<typeof cancellationWindow>[0]> = {}) => ({
  status: 'active' as const,
  takenAt: new Date(NOW - DAY),
  expiresAt: new Date(NOW + 100 * DAY),
  amountAgorot: 9000,
  redeemedAgorot: null,
  ...over,
})

describe('what a voucher shows', () => {
  it('is expired only when live and past its date', () => {
    expect(voucherDisplayState(pass(), NOW)).toBe('active')
    expect(voucherDisplayState(pass({ expiresAt: new Date(NOW) }), NOW)).toBe('expired')
    expect(voucherDisplayState({ status: 'refunded', expiresAt: new Date(NOW - DAY) }, NOW)).toBe('refunded')
  })
  it('splits My Pass into usable and past, newest first', () => {
    const live = pass()
    const old = pass({ expiresAt: new Date(NOW - DAY), takenAt: new Date(NOW - 9 * DAY) })
    const gone = { ...pass(), status: 'cancelled' as const, takenAt: new Date(NOW - 2 * DAY) }
    expect(splitWalletLists([live, old], [gone], NOW)).toEqual({ usable: [live], past: [gone, old] })
    expect(splitWalletLists([live], null, NOW).past).toBeNull()
  })
})

describe('who may ask to cancel', () => {
  it('is standard for 14 days, then only the 4-month right', () => {
    expect(cancellationWindow(pass({ takenAt: new Date(NOW - 14 * DAY) }), NOW)).toBe('standard')
    expect(cancellationWindow(pass({ takenAt: new Date(NOW - 15 * DAY) }), NOW)).toBe('extended')
    expect(cancellationWindow(pass({ takenAt: new Date(Date.UTC(2026, 7, 14)) }), NOW)).toBe('extended')
    expect(cancellationWindow(pass({ takenAt: new Date(Date.UTC(2026, 7, 13)) }), NOW)).toBeNull()
  })
  it.each([
    ['redeemed', { status: 'redeemed' as const }],
    ['refunded', { status: 'refunded' as const }],
    ['cancelled', { status: 'cancelled' as const }],
    ['expired', { expiresAt: new Date(NOW - DAY) }],
    ['partly used', { redeemedAgorot: 100 }],
    ['free', { amountAgorot: 0 }],
    ['undated', { takenAt: null }],
  ])('never a %s voucher', (_name, over) => {
    expect(cancellationWindow(pass(over), NOW)).toBeNull()
  })
})

describe('the statutory periods count whole Israeli calendar days', () => {
  // Bought 1 Dec 2026 at 09:00 Israel time (UTC+2): day 14 is 15 Dec, and it counts until midnight.
  const bought = Date.UTC(2026, 11, 1, 7, 0, 0)
  it('keeps the whole of day 14 inside the standard window', () => {
    expect(cancellationPeriod(bought, Date.UTC(2026, 11, 15, 21, 59, 59))).toBe('standard')
    expect(cancellationPeriod(bought, Date.UTC(2026, 11, 15, 22, 0, 0))).toBe('extended')
  })
  it('ends the 4 months at the end of that day, across a clock change and a short month', () => {
    expect(cancellationPeriod(bought, Date.UTC(2027, 3, 1, 20, 59, 59))).toBe('extended')
    expect(cancellationPeriod(bought, Date.UTC(2027, 3, 1, 21, 0, 0))).toBeNull()
    // 31 October + 4 months is the last day of February.
    expect(cancellationPeriod(Date.UTC(2026, 9, 31, 10), Date.UTC(2027, 1, 28, 21, 59, 59))).toBe('extended')
    expect(cancellationPeriod(Date.UTC(2026, 9, 31, 10), Date.UTC(2027, 1, 28, 22))).toBeNull()
  })
})

describe('prices', () => {
  it.each([[4.5, '₪4.50'], [4.45, '₪4.45'], [89, '₪89'], [100.1, '₪100.10']])('formats %s as %s', (amount, text) => {
    expect(formatPrice(amount)).toBe(text)
  })
})

describe('the periods start at the later of the purchase and the written disclosure', () => {
  // Bought 1 Dec 2026 at 23:59 Israel time; the confirmation went out two minutes later, on 2 Dec.
  const bought = Date.UTC(2026, 11, 1, 21, 59, 0)
  const sent = Date.UTC(2026, 11, 1, 22, 1, 0)

  it('takes the later of the two, and the purchase when there is no disclosure', () => {
    expect(cancellationStartMs(bought, sent)).toBe(sent)
    expect(cancellationStartMs(bought, bought - DAY)).toBe(bought)
    expect(cancellationStartMs(bought, null)).toBe(bought)
    expect(cancellationStartMs(bought)).toBe(bought)
  })

  it('gives the whole of day 14 after a disclosure that crossed midnight', () => {
    const lastMoment = Date.UTC(2026, 11, 16, 21, 59, 59) // 16 Dec 23:59:59 Israel
    const voucher = pass({ takenAt: new Date(bought), disclosureSentAt: new Date(sent), expiresAt: new Date(lastMoment + 200 * DAY) })
    expect(cancellationWindow(voucher, lastMoment)).toBe('standard')
    expect(cancellationWindow(voucher, lastMoment + 1000)).toBe('extended')
    expect(cancellationWindow({ ...voucher, disclosureSentAt: null }, lastMoment)).toBe('extended')
  })

  it('moves the 4-month period with it', () => {
    const voucher = pass({ takenAt: new Date(bought), disclosureSentAt: new Date(Date.UTC(2026, 11, 11, 10)), expiresAt: new Date(bought + 400 * DAY) })
    expect(cancellationWindow(voucher, Date.UTC(2027, 3, 11, 20, 59, 59))).toBe('extended')
    expect(cancellationWindow(voucher, Date.UTC(2027, 3, 11, 21, 0, 0))).toBeNull()
  })

  it('counts Israeli days across the autumn clock change', () => {
    // Disclosed 20 Oct 2026 (UTC+3); day 14 is 3 Nov (UTC+2), ending 21:59:59 UTC.
    const at = Date.UTC(2026, 9, 20, 9)
    expect(cancellationPeriod(at, Date.UTC(2026, 10, 3, 21, 59, 59))).toBe('standard')
    expect(cancellationPeriod(at, Date.UTC(2026, 10, 3, 22, 0, 0))).toBe('extended')
  })
})
