'use client'

import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { useAdminT } from '@/lib/admin/translations'
import { scrollRevealIntoView } from '@/lib/admin/scrollReveal'
import type { ChangedRow } from '@/lib/inventory/raayonitChangedList'
import Alert from '@/components/admin/Alert'
import { ApproveIgnore, type RowError } from '@/components/admin/inventory/changeLines'
import CardInfo from '@/components/admin/inventory/CardInfo'
import ChangesTable from '@/components/admin/inventory/ChangesTable'
import type { Card, RaayonitCards } from '@/components/admin/inventory/useRaayonitCards'

// Pending review: the ONE place a business or branch change waits for the team. What the sync applied by itself and what was already
// decided sit folded under it. While Raayonit is hidden the server refuses approvals that go live, so the tab says so and those wait.
// The kinds the server approves even while Raayonit is hidden (ACKNOWLEDGE_KINDS in lib/inventory/ledger/businessChangeApproval.ts).
const APPROVABLE_WHILE_HIDDEN: readonly string[] = ['updated', 'method_changed']

export default function PendingReviewTab({ store, displayOn }: { store: RaayonitCards; /** Null while unknown. */ displayOn: boolean | null }) {
  const { t } = useAdminT()
  const { busy, newCards, review, decide } = store
  // A business not on the site yet: its details and the one Approve with a quiet Ignore.
  const renderNewRow = (card: Card) => (
    <li key={card.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start" data-testid="new-business">
      <CardInfo card={card} />
      <ApproveIgnore t={t} busy={busy !== null} onApprove={() => void review('approve', card)} onIgnore={() => void review('reject', card)} />
    </li>
  )
  return (
    <div>
      <p className="mb-4 text-sm text-adm-muted">{t('rc.wf.hint.review')}</p>
      {displayOn === false && store.reviewRows.some((r) => !APPROVABLE_WHILE_HIDDEN.includes(r.kind)) && <Alert tone="warning" className="mb-4">{t('inv.review.needDisplay')}</Alert>}
      <ReviewList rows={store.changes === null ? null : store.reviewRows} log={store.autoLog} history={store.historyRows} busy={busy !== null} isBlocked={(r) => displayOn === false && !APPROVABLE_WHILE_HIDDEN.includes(r.kind)} hasLegacy={newCards.length > 0}
        onApprove={(r) => void decide(r, 'approve', [])} onIgnore={(r) => void decide(r, 'dismiss', [])} errors={store.rowErrors} onDismissError={store.clearRowError}
        legacy={newCards.length > 0 && (
          <section aria-labelledby="rc-legacy-new" className="mt-4 first:mt-0">
            <h3 id="rc-legacy-new" className="mb-1.5 flex gap-1.5 px-1 text-sm font-semibold text-adm-text">{t('rc.wf.new')} <bdi dir="ltr" className="tabular-nums text-adm-muted">{newCards.length}</bdi></h3>
            <ul className="divide-y divide-adm-line overflow-hidden rounded-2xl border border-adm-line bg-adm-surface">{newCards.map(renderNewRow)}</ul>
          </section>
        )} />
    </div>
  )
}

// Needs your review: one table of the changes that need a decision (Approve applies it and the row leaves at once; Ignore hides it until Raayonit's
// content for the business changes). Routine updates the sync applied itself sit folded in a log below, and so do the changes already decided.
function ReviewList({ rows, log, history, legacy, hasLegacy, busy, isBlocked, onApprove, onIgnore, errors, onDismissError }: {
  rows: ChangedRow[] | null; log: ChangedRow[]; history: ChangedRow[]; legacy: ReactNode; hasLegacy: boolean
  busy: boolean; isBlocked: (r: ChangedRow) => boolean; onApprove: (r: ChangedRow) => void; onIgnore: (r: ChangedRow) => void; errors: Record<string, RowError>; onDismissError: (id: string) => void
}) {
  const { t } = useAdminT()
  if (rows === null) return null
  const fold = (label: string, list: ChangedRow[], testId: string, hint?: string) => list.length > 0 && (
    <details className="mt-4 scroll-mb-6 rounded-2xl border border-adm-line bg-adm-surface" data-testid={testId} onToggle={(e) => { if (e.currentTarget.open) scrollRevealIntoView(e.currentTarget) }}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 px-4 text-sm font-semibold text-adm-text-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent">{label}<bdi dir="ltr" className="tabular-nums text-adm-muted">{list.length}</bdi></summary>
      <div className="border-t border-adm-line p-3">
        {hint ? <p className="mb-3 text-xs text-adm-muted">{hint}</p> : null}
        <ChangesTable rows={list} testId={`${testId}-table`} />
      </div>
    </details>
  )
  return (
    <div>
      {rows.length === 0 && hasLegacy ? null : rows.length === 0 ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-adm-line px-4 py-6 text-center text-sm text-adm-muted"><Check className="size-4" strokeWidth={1.75} aria-hidden="true" />{t('rc.rv.empty')}</p>
      ) : (
        <ChangesTable rows={rows} errors={errors} actions={{ busy, isBlocked, onApprove, onIgnore, onDismissError }} />
      )}
      {legacy}
      {fold(t('rc.tbl.auto'), log, 'auto-log', t('rc.tbl.autoHint'))}
      {fold(t('rc.rv.history'), history, 'decided-log')}
    </div>
  )
}
