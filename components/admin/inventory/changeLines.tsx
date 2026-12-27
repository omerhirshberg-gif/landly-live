'use client'

import type { ReactNode } from 'react'
import { CircleAlert, RotateCw, X } from 'lucide-react'
import { describeChange, type DescribedChange, type LabelLang } from '@/lib/inventory/raayonitChangeLabels'
import type { ChangedRow } from '@/lib/inventory/raayonitChangedList'
import type { useAdminT } from '@/lib/admin/translations'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'

// The pieces of the review table (ChangesTable.tsx) and the new-business list (PendingReviewTab.tsx): an updated business's before/after lines,
// the single Approve with a quiet Ignore beside it, and a failed action shown inline under them. Hebrew names and addresses sit in
// <bdi dir="auto">, phones and numbers in <bdi dir="ltr">. Only monochrome line icons.

type T = ReturnType<typeof useAdminT>['t']

/** A failed action on one row: shown under its buttons, with a retry of the same action. */
export interface RowError { text: string; retry: () => void }

export interface Line { what: ReactNode; before: ReactNode; after: ReactNode }

const ltr = (s: string) => <bdi dir="ltr" className="whitespace-nowrap tabular-nums">{s}</bdi>
const value = (v: string, isLtr: boolean) => (isLtr ? ltr(v) : v)
const whatOf = (c: DescribedChange): ReactNode => (
  <>{c.fieldLabel}{c.branchAddress ? <> {'—'} {c.branchWord} <bdi dir="auto">{c.branchAddress}</bdi></> : null}</>
)

/** An updated business's lines, one per changed field or branch, before and after. */
export function linesOf(row: ChangedRow, lang: LabelLang): Line[] {
  const described = (row.changes.length ? row.changes : [{ businessId: row.id, businessName: row.nameHe, changeType: 'other' as const, branch: '', before: '', after: '' }]).map((c) => describeChange(c, lang))
  return described.map((c) => ({ what: whatOf(c), before: value(c.beforeValue, c.beforeLtr), after: value(c.afterValue, c.afterLtr) }))
}

/** The one decision a row offers: Approve applies it; Ignore, quiet beside it, keeps things as they are. */
export function ApproveIgnore({ t, busy, blocked = false, onApprove, onIgnore }: { t: T; busy: boolean; /** Approving is refused right now; ignoring still works. */ blocked?: boolean; onApprove: () => void; onIgnore: () => void }) {
  return (
    <span className="flex flex-col items-stretch gap-1 sm:items-start">
      <button type="button" className={`${PRIMARY_BUTTON} min-h-11 w-full sm:w-auto`} disabled={busy || blocked} onClick={onApprove} data-testid="approve">{t('rc.tbl.approve')}</button>
      <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-lg px-2 text-[13px] text-adm-muted underline-offset-4 hover:text-adm-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent disabled:opacity-50 sm:justify-start" disabled={busy} onClick={onIgnore} data-testid="ignore">{t('rc.tbl.ignore')}</button>
    </span>
  )
}

/** The failure of an action on a row, right under its buttons: what went wrong in plain words, Retry and Dismiss. */
export function InlineError({ error, t, onDismiss, busy }: { error: RowError; t: T; onDismiss: () => void; busy: boolean }) {
  return (
    <div role="alert" className="mt-2.5 flex flex-col gap-2 rounded-xl border border-adm-danger-line bg-adm-danger-soft px-3 py-2.5 text-[13px] text-adm-danger sm:flex-row sm:items-center" data-testid="row-error">
      <p className="flex min-w-0 flex-1 items-start gap-2 font-medium"><CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />{error.text}</p>
      <div className="flex shrink-0 gap-2">
        <button type="button" disabled={busy} onClick={error.retry} className={`${SECONDARY_BUTTON} min-h-11`}><RotateCw className="size-4" strokeWidth={1.75} aria-hidden="true" />{t('rc.rv.retry')}</button>
        <button type="button" onClick={onDismiss} aria-label={t('rc.rv.dismissError')} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-adm-danger hover:bg-adm-danger-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent"><X className="size-4" strokeWidth={1.75} aria-hidden="true" /></button>
      </div>
    </div>
  )
}
