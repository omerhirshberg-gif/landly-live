'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { adminFetch } from '@/lib/admin/adminSession'
import { approveImport, BatchError, downloadRejectedRows, rejectedByAmount, stageImport, type StagedBatch } from '@/lib/admin/importBatches'
import { groupsFor, planUpload, shekels, totalOf, type UploadGroup, type UploadTarget } from '@/lib/admin/stockCards'
import { useAdminT } from '@/lib/admin/translations'
import { maskCode, MAX_SHEET_ROWS, parseCodeSheet, PREVIEW_ROWS, type ParsedSheet, type SheetEntry } from '@/lib/inventory/parseCodeSheet'
import { isSheetFile, MAX_SHEET_BYTES, readCodeSheetFile } from '@/lib/inventory/readCodeSheetFile'
import Alert from '@/components/admin/Alert'
import { ADMIN_HINT, ADMIN_INPUT, ADMIN_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import PoolSheet from './PoolSheet'
import Rich from './Rich'

export type RaayonitStock = UploadTarget

/** The voucher amounts a file may carry: the opened stock's own value, or every stock's, ascending. */
export function acceptedValues(stocks: Pick<UploadTarget, 'faceValueAgorot'>[], fixed?: Pick<UploadTarget, 'faceValueAgorot'>): string {
  const list = fixed ? [fixed.faceValueAgorot] : stocks.map((s) => s.faceValueAgorot)
  return [...new Set(list.map((v) => v / 100))].sort((a, b) => a - b).join(', ')
}

type Group = UploadGroup<SheetEntry>
/** What happened to one amount's codes. `saved`: staged, on sale only once approved. `added`: an older stock, on sale at once. */
type Outcome = { kind: 'saved' | 'added'; /** Null when the import is saved but its refused rows could not be read back. */ ok: number | null; rejected: number } | { kind: 'failed'; text: string }

// Raayonit's two-column Excel file (voucher code, voucher amount) added to the voucher stocks, in two steps:
//   1. Save for approval   every amount goes to the store checkout sells it from (lib/admin/stockCards.ts): ledger values together as one
//                          import checked against the invoice, values still on an older stock straight to that stock
//   2. Approve             puts the saved import on sale. Closing first is fine: it waits in Import history.
// A file may mix values and stores. Each amount shows where it goes, or why it is left out, and then its own result; a part that failed
// is retried alone. The server re-checks every row and stores the codes encrypted.
export default function RaayonitStockModal({ stocks, fixed, onClose, onDone }: { stocks: RaayonitStock[]; fixed?: RaayonitStock; onClose: () => void; onDone: (message: string) => void }) {
  const { t } = useAdminT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; sheet: ParsedSheet } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invoice, setInvoice] = useState('')
  const [expires, setExpires] = useState('')
  const [reason, setReason] = useState('')
  const [batch, setBatch] = useState<StagedBatch | null>(null)
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({})

  const handleFile = useCallback(async (picked: File | undefined) => {
    if (!picked) return
    setError(null)
    if (!isSheetFile(picked)) return setError(t('upload.unsupported'))
    if (picked.size > MAX_SHEET_BYTES) return setError(t('upload.tooLarge'))
    setReading(true)
    try {
      const sheet = parseCodeSheet(await readCodeSheetFile(picked))
      if (sheet.entries.length === 0) setError(t('upload.noCodes'))
      else setFile({ name: picked.name, sheet })
    } catch {
      setError(t('upload.unreadable'))
    }
    setReading(false)
    if (inputRef.current) inputRef.current.value = ''
  }, [t])

  const groups = useMemo<Group[]>(() => (file ? planUpload(file.sheet.entries, stocks, fixed) : []), [file, stocks, fixed])
  const ledger = groupsFor(groups, 'ledger')
  const pools = groupsFor(groups, 'pool')
  const isDone = (g: Group) => outcomes[g.amount] !== undefined && outcomes[g.amount]!.kind !== 'failed'
  const ledgerOpen = ledger.filter((g) => !isDone(g))
  const poolsOpen = pools.filter((g) => !isDone(g))
  const open = ledgerOpen.length + poolsOpen.length
  const started = Object.values(outcomes).some((o) => o.kind !== 'failed')
  const ledgerTotal = totalOf(ledger)
  const invoiceTotal = Number(invoice.replace(/,/g, ''))
  const needsInvoice = ledgerOpen.length > 0
  const awaiting = batch !== null && batch.rowsOk > 0
  const added = Object.values(outcomes).reduce((n, o) => (o.kind === 'added' ? n + (o.ok ?? 0) : n), 0)

  // Rows the file reader itself could not use, by reason: shown so the counts above always add up to the file.
  const skippedRows = file ? ([['upload.duplicates', file.sheet.duplicates], ['upload.empty', file.sheet.empty], ['upload.badAmounts', file.sheet.badAmounts], ['upload.tooLong', file.sheet.problems.filter((p) => p.reason === 'too_long').length]] as const).filter(([, n]) => n > 0) : []

  const submit = async () => {
    setBusy(true)
    setError(null)
    const next: Record<number, Outcome> = { ...outcomes }
    if (ledgerOpen.length > 0) {
      try {
        const staged = await stageImport({ fileName: file!.name, rows: ledgerOpen.flatMap((g) => g.entries), invoiceTotal, expiresAt: expires || null })
        setBatch(staged)
        // Per amount: what was refused. The import is already saved, so a failed read here must not look like a failed save.
        const refused = staged.rowsRejected > 0 ? await rejectedByAmount(staged.batchId).catch(() => null) : new Map<number, number>()
        for (const g of ledgerOpen) {
          const rejected = refused?.get(g.amount) ?? 0
          next[g.amount] = { kind: 'saved', ok: refused ? g.entries.length - rejected : null, rejected }
        }
      } catch (err) {
        const text = err instanceof BatchError && err.status === 409 ? t('upload.alreadyImported') : (err as Error).message || t('upload.failed')
        for (const g of ledgerOpen) next[g.amount] = { kind: 'failed', text }
      }
    }
    for (const g of poolsOpen) {
      try {
        const res = await adminFetch(`/api/admin/pools/${g.target!.id}/codes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: g.entries }) })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error)
        next[g.amount] = { kind: 'added', ok: body.added ?? 0, rejected: (body.duplicates ?? 0) + (body.invalid ?? 0) + (body.wrongAmount ?? 0) }
      } catch (err) {
        next[g.amount] = { kind: 'failed', text: (err as Error).message || t('upload.failed') }
      }
    }
    setOutcomes(next)
    setBusy(false)
  }

  const approve = async () => {
    if (!batch) return
    setBusy(true)
    setError(null)
    try {
      const res = await approveImport(batch.batchId, batch.totalsMatch ? undefined : reason.trim())
      if (!res.complete) throw new Error(t('upload.approvePartial'))
      onDone(t('upload.onSale', { n: batch.rowsOk + added }))
    } catch (err) {
      setError((err as Error).message || t('led.failed'))
      setBusy(false)
    }
  }

  // Closing after something was saved still refreshes the page and says where it is.
  const close = () => {
    if (busy) return
    if (!started) return onClose()
    onDone(awaiting ? t('upload.savedForLater') : t('upload.addedNow', { n: added }))
  }

  return (
    <PoolSheet title={t(awaiting ? 'upload.titleApprove' : 'upload.title')} onClose={close} wide>
      {error && <Alert className="mb-4">{error}</Alert>}
      {!file ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void handleFile(e.dataTransfer.files[0]) }}
          className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors ${dragging ? 'border-adm-accent bg-adm-accent-soft' : 'border-adm-line-strong bg-adm-sunken'}`}
        >
          <p className="text-base font-semibold text-adm-text">{reading ? t('upload.reading') : t('upload.drop')}</p>
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv,text/csv" className="sr-only" tabIndex={-1} aria-label={t('upload.choose')} onChange={(e) => void handleFile(e.target.files?.[0])} />
          <button type="button" className={SECONDARY_BUTTON} disabled={reading} onClick={() => inputRef.current?.click()}>
            <i className="fa-solid fa-folder-open text-xs" aria-hidden="true" />
            {t('upload.choose')}
          </button>
          <p className="text-xs text-adm-muted">
            <bdi dir="ltr">.xlsx</bdi> {t('upload.or')} <bdi dir="ltr">.csv</bdi> · <Rich text={t('upload.formats')} vars={{ n: MAX_SHEET_ROWS, values: acceptedValues(stocks, fixed) }} />
          </p>
          {fixed && <p className={ADMIN_HINT}><Rich text={t('upload.onlyFixed')} vars={{ value: `₪${shekels(fixed.faceValueAgorot)}` }} /></p>}
        </div>
      ) : (
        <div className="space-y-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-adm-text">
            <i className="fa-solid fa-file-excel text-adm-ok" aria-hidden="true" />
            <bdi dir="ltr" className="min-w-0 break-all">{file.name}</bdi>
          </p>
          <section aria-labelledby="upload-groups">
            <h3 id="upload-groups" className="mb-2 text-sm font-semibold text-adm-text">{t('upload.byValue')}</h3>
            <ul className="divide-y divide-adm-line overflow-hidden rounded-xl border border-adm-line bg-adm-surface" data-testid="upload-groups" aria-live="polite">
              {groups.map((g) => <GroupRow key={g.amount} group={g} outcome={outcomes[g.amount]} fixed={fixed} />)}
            </ul>
          </section>

          {!started && (
            <>
              {skippedRows.length > 0 && (
                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  {skippedRows.map(([key, n]) => (
                    <div key={key}><dt className="text-adm-muted">{t(key)}</dt><dd className="font-semibold tabular-nums text-adm-text"><bdi dir="ltr">{n}</bdi></dd></div>
                  ))}
                </dl>
              )}
              <details className="rounded-xl border border-adm-line bg-adm-surface">
                <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-adm-text-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent">{t('upload.preview')}</summary>
                <table className="w-full border-t border-adm-line text-start text-xs" aria-label={t('upload.preview')}>
                  <thead className="bg-adm-sunken font-semibold text-adm-muted">
                    <tr><th scope="col" className="px-4 py-2 text-start">{t('upload.col.code')}</th><th scope="col" className="px-4 py-2 text-start">{t('upload.col.amount')}</th></tr>
                  </thead>
                  <tbody className="divide-y divide-adm-line">
                    {file.sheet.entries.slice(0, PREVIEW_ROWS).map((entry, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2 font-mono"><bdi dir="ltr">{maskCode(entry.code)}</bdi></td>
                        <td className="px-4 py-2 tabular-nums"><bdi dir="ltr">₪{entry.amount}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="px-4 pb-3 pt-2 text-xs text-adm-muted">{t('upload.maskedNote')}</p>
              </details>
              {!file.sheet.headerFound && <Alert tone="warning">{t('upload.noHeader')}</Alert>}
              {file.sheet.tooMany && <Alert tone="warning"><Rich text={t('upload.tooMany')} vars={{ n: MAX_SHEET_ROWS }} /></Alert>}
            </>
          )}

          {needsInvoice && (
            <div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="upload-invoice" className={ADMIN_LABEL}>{t('led.import.invoice')}</label>
                  <input id="upload-invoice" className={`${ADMIN_INPUT} tabular-nums`} inputMode="decimal" dir="ltr" value={invoice} onChange={(e) => setInvoice(e.target.value)} aria-describedby="upload-invoice-hint" />
                </div>
                <div>
                  <label htmlFor="upload-expires" className={ADMIN_LABEL}>{t('led.import.expires')}</label>
                  <input id="upload-expires" className={ADMIN_INPUT} type="date" dir="ltr" value={expires} onChange={(e) => setExpires(e.target.value)} />
                </div>
              </div>
              <p id="upload-invoice-hint" className={ADMIN_HINT}>
                <Rich text={t(pools.length > 0 ? 'upload.invoiceHintMixed' : 'upload.invoiceHint')} vars={{ total: `₪${ledgerTotal.toLocaleString('en-IL')}`, values: ledger.map((g) => `₪${g.amount}`).join(', ') }} />
              </p>
            </div>
          )}

          {batch && awaiting && open === 0 && (
            <div className="rounded-xl border border-adm-line bg-adm-sunken p-4" data-testid="approve-step">
              <p className="text-sm font-semibold text-adm-text"><Rich text={t('upload.readyToApprove')} vars={{ n: batch.rowsOk }} /></p>
              <p className="mt-1 text-sm text-adm-muted"><Rich text={t('led.batch.total')} vars={{ expected: `₪${shekels(batch.invoiceTotalExpectedAgorot)}`, actual: `₪${shekels(batch.invoiceTotalActualAgorot)}` }} /></p>
              {!batch.totalsMatch && (
                <div className="mt-3">
                  <label htmlFor="upload-reason" className={ADMIN_LABEL}>{t('led.batch.mismatch')}</label>
                  <input id="upload-reason" className={ADMIN_INPUT} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {batch && batch.rowsRejected > 0 && (
            <button type="button" className={SECONDARY_BUTTON} onClick={() => void downloadRejectedRows(batch.batchId).catch(() => setError(t('led.failed')))}>
              <i className="fa-solid fa-download text-xs" aria-hidden="true" />{t('led.batch.report')} <bdi dir="ltr" className="tabular-nums">{batch.rowsRejected}</bdi>
            </button>
          )}

          {open === 0 && !started && <Alert tone="warning">{t('upload.nothing')}</Alert>}
          <div className="flex flex-col gap-3 sm:flex-row">
            {open > 0 ? (
              <button type="button" className={PRIMARY_BUTTON} disabled={busy || (needsInvoice && !(invoiceTotal > 0))} onClick={() => void submit()}>
                {busy ? t('upload.committing') : Object.keys(outcomes).length > 0 ? t('rc.rv.retry') : ledger.length > 0 ? t('led.import.stage') : <span><Rich text={t('upload.commit')} vars={{ n: pools.reduce((n, g) => n + g.entries.length, 0) }} /></span>}
              </button>
            ) : awaiting ? (
              <button type="button" className={PRIMARY_BUTTON} disabled={busy || (!batch!.totalsMatch && !reason.trim())} onClick={() => void approve()}>{busy ? t('upload.approving') : t('upload.approve')}</button>
            ) : null}
            {started
              ? <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={close}>{t(awaiting ? 'upload.later' : 'common.close')}</button>
              : <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={() => { setFile(null); setOutcomes({}); setError(null) }}>{t('upload.chooseAnother')}</button>}
          </div>
        </div>
      )}
    </PoolSheet>
  )
}

/** One amount of the file: how many codes, where they go (or why not), then what happened to them. */
function GroupRow({ group, outcome, fixed }: { group: Group; outcome?: Outcome; fixed?: RaayonitStock }) {
  const { t } = useAdminT()
  const only = fixed ? `₪${shekels(fixed.faceValueAgorot)}` : ''
  const failed = outcome?.kind === 'failed'
  return (
    <li className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <span className="shrink-0 font-semibold text-adm-text"><bdi dir="ltr" className="tabular-nums">₪{group.amount}</bdi> · <Rich text={t('upload.codes')} vars={{ n: group.entries.length }} /></span>
      <span className={`min-w-0 sm:text-end ${failed || group.skip ? 'text-adm-danger' : outcome ? 'text-adm-ok' : 'text-adm-muted'}`} role={failed ? 'alert' : undefined}>
        {group.skip ? <Rich text={t(`upload.skip.${group.skip}`)} vars={{ only }} />
          : !outcome ? t(group.target!.store === 'ledger' ? 'upload.to.ledger' : 'upload.to.pool')
          : outcome.kind === 'failed' ? outcome.text
          : <>{outcome.ok === null ? t('upload.result.savedPlain') : <Rich text={t(outcome.kind === 'saved' ? 'upload.result.saved' : 'upload.result.added')} vars={{ n: outcome.ok }} />}{outcome.rejected > 0 ? <> · <Rich text={t('upload.result.rejected')} vars={{ n: outcome.rejected }} /></> : null}</>}
      </span>
    </li>
  )
}
