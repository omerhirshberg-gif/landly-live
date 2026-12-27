'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import type { InventoryOffer, InventoryPool } from '@/lib/admin/inventoryRows'
import { buildStockCards, type LedgerProductRow } from '@/lib/admin/stockCards'

export interface ImportBatchRow {
  id: string; fileName: string; rowsTotal: number; rowsOk: number; rowsRejected: number; status: 'pending_approval' | 'approved' | 'rejected'
  invoiceTotalExpectedAgorot: number; invoiceTotalActualAgorot: number; importedAt: string | null; stagingComplete: boolean
}
export interface StockAlertRow { id: string; kind?: string; title?: string; message?: string; detail?: Record<string, unknown>; createdAt: string | null }

interface PoolsPayload { offers: InventoryOffer[]; pools: InventoryPool[]; encryptionConfigured: boolean }
interface LedgerPayload { products: LedgerProductRow[]; batches: ImportBatchRow[]; alerts: StockAlertRow[]; raayonitDisplay: boolean }

// The page's stock: both stores are needed to know which one sells each value, so one without the other is a failed load, never a
// guess (a guess would send new codes to the wrong store).
export function useStock() {
  const [data, setData] = useState<(PoolsPayload & LedgerPayload) | null>(null)
  const [failed, setFailed] = useState(false)
  const reload = useCallback(async () => {
    try {
      const [pools, ledger] = await Promise.all([adminFetch('/api/admin/pools'), adminFetch('/api/admin/inventory')])
      if (!pools.ok || !ledger.ok) throw new Error()
      setData({ ...(await ledger.json() as LedgerPayload), ...(await pools.json() as PoolsPayload) })
      setFailed(false)
    } catch {
      setData(null)
      setFailed(true)
    }
  }, [])
  useEffect(() => { void reload() }, [reload])
  const cards = useMemo(() => (data ? buildStockCards(data.pools, data.products, data.offers) : []), [data])
  return { data, failed, cards, reload }
}
