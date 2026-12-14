import { voucherDisplayState, type VoucherStatus } from './status'

// My Pass's three tabs: usable passes, redeemed ones (their own list), and the past ones: expired, cancelled, refunded.
type Listed = { status: VoucherStatus; expiresAt: Date | null; takenAt: Date | null }

export function splitWalletLists<T extends Listed>(active: T[] | null, closed: T[] | null, nowMs: number): { usable: T[] | null; past: T[] | null } {
  const usable = active && active.filter((v) => voucherDisplayState(v, nowMs) === 'active')
  if (!active || !closed) return { usable, past: null }
  const past = [...active.filter((v) => voucherDisplayState(v, nowMs) === 'expired'), ...closed]
  return { usable, past: past.sort((a, b) => (b.takenAt?.getTime() ?? 0) - (a.takenAt?.getTime() ?? 0)) }
}
