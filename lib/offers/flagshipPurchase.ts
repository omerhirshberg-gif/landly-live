// The Raayonit Card's 1-click purchase: which voucher value is selected, and whether it can be bought at all. Pure, shared by the
// website and the Expo app. The card can be bought any number of times, so owning a value never blocks it; how many a member may
// buy in a day is the server's call (lib/payments/raayonitVelocity.ts).
import type { OfferVariant } from './variants'

export type PurchaseBlock = 'comingSoon' | 'expired' | 'soldOut' | null

export interface FlagshipPurchaseInput {
  variants: readonly OfferVariant[]
  /** The pool the member tapped (or opened with ?denomination=); '' for none. */
  picked: string
  expiryDate?: Date | null
  totalQuantity?: number | null
  claimedCount?: number
  now: number
  /** Launch-pending mode: the card is shown but cannot be bought yet. Wins over every other state. */
  comingSoon?: boolean
}

export interface FlagshipPurchase {
  /** The value to buy: the picked one, else the highest (the ladder's "Best value"). Undefined with no variants. */
  selected: OfferVariant | undefined
  block: PurchaseBlock
}

export function flagshipPurchase(input: FlagshipPurchaseInput): FlagshipPurchase {
  const { variants, picked, expiryDate, totalQuantity, claimedCount = 0, now, comingSoon = false } = input
  const byValue = [...variants].sort((a, b) => b.faceValueAgorot - a.faceValueAgorot)
  const selected = variants.find((v) => v.poolId === picked) ?? byValue[0]
  const block: PurchaseBlock = comingSoon
    ? 'comingSoon'
    : expiryDate && expiryDate.getTime() < now
      ? 'expired'
      : typeof totalQuantity === 'number' && totalQuantity - claimedCount <= 0
        ? 'soldOut'
        : null
  return { selected, block }
}
