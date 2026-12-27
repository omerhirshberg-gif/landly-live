import { DEFAULT_LOW_STOCK, isOfferLinkedToPool, stockHealth, type InventoryOffer, type InventoryPool, type StockHealth } from './inventoryRows'

// One stock card per Raayonit voucher value, from the store checkout really sells from. A value with an ACTIVE ledger product
// (inventoryProducts/{poolId}) is reserved, sold and counted in the ledger; its old couponPools counters stopped moving the day it was
// migrated. Any other value still sells from its couponPools stock. The same rule decides where uploaded codes go, so a code can never
// land in the store nobody sells from. Pure: the page, the upload dialog and the tests share it.

export type StockStore = 'ledger' | 'pool'

/** A product of GET /api/admin/inventory. */
export interface LedgerProductRow {
  id: string
  supplierId?: string
  title: string
  faceValueAgorot: number
  salePriceAgorot: number
  issueMode?: string
  active: boolean
  lowStockThreshold?: number
  counts: Record<string, number>
}

export interface StockCard {
  id: string
  title: string
  faceValueAgorot: number
  priceAgorot: number
  store: StockStore
  /** Codes a member can buy right now. */
  available: number
  /** Sold and handed to a member, not used yet (an older stock does not know about use: every code it sold). */
  delivered: number
  /** The ledger's other statuses; null for an older stock, which does not track them. */
  ledger: { reserved: number; redeemed: number; partial: number; cancelled: number } | null
  linkedOffers: number
  health: StockHealth
  archived: boolean
}

export function buildStockCards(pools: readonly InventoryPool[], products: readonly LedgerProductRow[], offers: readonly Pick<InventoryOffer, 'poolId' | 'variantPoolIds'>[]): StockCard[] {
  const sellable = products.filter((p) => p.active && p.issueMode !== 'dynamic' && (p.supplierId ?? 'raayonit') === 'raayonit')
  const linked = (id: string) => offers.filter((o) => isOfferLinkedToPool(o, id)).length
  const fromLedger = sellable.map((p): StockCard => {
    const n = (status: string) => p.counts[status] ?? 0
    return {
      id: p.id, title: p.title, faceValueAgorot: p.faceValueAgorot, priceAgorot: p.salePriceAgorot, store: 'ledger',
      available: n('IN_STOCK'), delivered: n('DELIVERED') + n('SOLD'),
      ledger: { reserved: n('RESERVED'), redeemed: n('REDEEMED'), partial: n('PARTIALLY_REDEEMED'), cancelled: n('CANCELLED') },
      linkedOffers: linked(p.id), health: stockHealth(n('IN_STOCK'), p.lowStockThreshold ?? DEFAULT_LOW_STOCK), archived: false,
    }
  })
  const inLedger = new Set(sellable.map((p) => p.id))
  const fromPools = pools.filter((p) => p.faceValueAgorot != null && !inLedger.has(p.poolId)).map((p): StockCard => ({
    id: p.poolId, title: p.title ?? '', faceValueAgorot: p.faceValueAgorot ?? 0, priceAgorot: p.priceAgorot ?? 0, store: 'pool',
    available: Math.max(0, p.remainingCount), delivered: p.allocatedCount, ledger: null,
    linkedOffers: linked(p.poolId), health: stockHealth(Math.max(0, p.remainingCount), p.warningThreshold), archived: p.status === 'archived',
  }))
  // By value; if two stocks ever share one, the one offers sell from comes first (and so receives the codes).
  return [...fromLedger, ...fromPools].sort((a, b) => a.faceValueAgorot - b.faceValueAgorot || Number(a.archived) - Number(b.archived) || b.linkedOffers - a.linkedOffers)
}

export type UploadTarget = Pick<StockCard, 'id' | 'title' | 'faceValueAgorot' | 'store' | 'archived'>

/** Why the codes of one amount are not uploaded. */
export type SkipReason = 'other_value' | 'no_stock' | 'archived'

export interface UploadGroup<E> { amount: number; entries: E[]; target: UploadTarget | null; skip: SkipReason | null }

/**
 * Every row of a sheet, grouped by amount, each group with the stock it goes to or the reason it is left out. Nothing is dropped: the
 * groups always add up to the sheet. With `fixed`, only that stock's own value is taken.
 */
export function planUpload<E extends { amount: number }>(entries: readonly E[], targets: readonly UploadTarget[], fixed?: UploadTarget): UploadGroup<E>[] {
  const byAmount = new Map<number, E[]>()
  for (const e of entries) byAmount.set(e.amount, [...(byAmount.get(e.amount) ?? []), e])
  return [...byAmount].sort((a, b) => a[0] - b[0]).map(([amount, list]) => {
    const match = (fixed ? [fixed] : targets).find((s) => s.faceValueAgorot === amount * 100) ?? null
    const skip: SkipReason | null = !match ? (fixed ? 'other_value' : 'no_stock') : match.archived ? 'archived' : null
    return { amount, entries: list, target: skip ? null : match, skip }
  })
}

export const groupsFor = <E>(groups: readonly UploadGroup<E>[], store: StockStore) => groups.filter((g) => g.target?.store === store)
export const totalOf = <E>(groups: readonly UploadGroup<E>[]) => groups.reduce((sum, g) => sum + g.amount * g.entries.length, 0)

/** "1,250" or "133.50" from agorot, for a ₪ amount. */
export const shekels = (agorot: number) => (agorot / 100).toLocaleString('en-IL', { minimumFractionDigits: agorot % 100 ? 2 : 0, maximumFractionDigits: 2 })
