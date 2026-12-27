import { adminFetch } from './adminSession'

// The admin's calls on a staged import (app/api/admin/inventory/batches), shared by the upload dialog and Import history.

export interface StagedBatch { batchId: string; rowsTotal: number; rowsOk: number; rowsRejected: number; invoiceTotalExpectedAgorot: number; invoiceTotalActualAgorot: number; totalsMatch: boolean }

/** A refused call: the server's message and its status, so the caller can explain the ones it knows. */
export class BatchError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await adminFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new BatchError(typeof json.error === 'string' ? json.error : '', res.status)
  return json as T
}

export const stageImport = (input: { fileName: string; rows: { code: string; amount: number }[]; invoiceTotal: number; expiresAt: string | null }) => post<StagedBatch>('/api/admin/inventory/batches', input)
export const approveImport = (id: string, mismatchReason?: string) => post<{ approved: number; complete: boolean }>(`/api/admin/inventory/batches/${id}`, { action: 'approve', mismatchReason })
export const rejectImport = (id: string, reason: string) => post<{ voided: number }>(`/api/admin/inventory/batches/${id}`, { action: 'reject', reason })

/** How many rows of each amount (in shekels) an import refused; the 0 key counts rows without a readable amount. */
export async function rejectedByAmount(id: string): Promise<Map<number, number>> {
  const res = await adminFetch(`/api/admin/inventory/batches/${id}`)
  if (!res.ok) throw new BatchError('', res.status)
  const rows = ((await res.json()).rejectedRows ?? []) as { amountAgorot: number | null }[]
  const out = new Map<number, number>()
  for (const r of rows) { const key = (r.amountAgorot ?? 0) / 100; out.set(key, (out.get(key) ?? 0) + 1) }
  return out
}

export async function downloadRejectedRows(id: string): Promise<void> {
  const res = await adminFetch(`/api/admin/inventory/batches/${id}?format=csv`)
  if (!res.ok) throw new BatchError('', res.status)
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = `rejected-rows-${id.slice(0, 12)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
