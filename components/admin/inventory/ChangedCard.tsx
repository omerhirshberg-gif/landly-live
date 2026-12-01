'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { scrollRevealIntoView } from '@/lib/admin/scrollReveal'
import { isolateLtr } from '@/lib/home/superShowcase'
import { Archive, ArrowLeftRight, ArrowRight, Check, CircleAlert, CircleCheck, CirclePlus, Info, Link2, MapPin, MapPinOff, Minus, RotateCw, X, type LucideIcon } from 'lucide-react'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { describeChange, type DescribedChange, type LabelLang } from '@/lib/inventory/raayonitChangeLabels'
import { isDecisionState, type ChangedRow, type ReviewState } from '@/lib/inventory/raayonitChangedList'
import { useAdminT } from '@/lib/admin/translations'
import StatusBadge, { type StatusTone } from '@/components/admin/StatusBadge'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'

type T = ReturnType<typeof useAdminT>['t']

// One badge per change, from its single state. A reviewed change shows how it was decided (approved / dismissed).
const STATE_BADGE: Record<ReviewState, { tone: StatusTone; Icon: LucideIcon }> = {
  new_business: { tone: 'blue', Icon: CirclePlus },
  business_closed: { tone: 'amber', Icon: Archive },
  branch_removal: { tone: 'amber', Icon: MapPinOff },
  auto_applied: { tone: 'emerald', Icon: CircleCheck },
  method_changed: { tone: 'blue', Icon: ArrowLeftRight },
  noted: { tone: 'slate', Icon: Info },
  reviewed: { tone: 'slate', Icon: Check },
}
/** Changes shown before "Show all": a business with 20 changed branches stays one compact card. */
export const COMPACT_LINES = 3

/** A failed action on this card: shown under its buttons, with a retry of the same action. */
export interface RowError { text: string; retry: () => void }

export interface ChangedActions {
  busy: boolean
  /** Marks "already applied" changes reviewed (this one, plus the linked ones when the box is ticked); `rowId` places a failure on this card. */
  onReview: (ids: string[], rowId?: string) => void
  /** Hides this card's error. */
  onDismissError?: (id: string) => void
  /** Decides a change that needs one; `alsoIds` are the linked businesses' changes. */
  onDecide: (row: ChangedRow, action: 'approve' | 'dismiss', alsoIds: string[]) => void
}

interface Line { what: ReactNode; before: ReactNode; after: ReactNode }

const ltr = (s: string) => <bdi dir="ltr" className="whitespace-nowrap tabular-nums">{s}</bdi>
const value = (v: string, isLtr: boolean) => (isLtr ? ltr(v) : v)
const whatOf = (c: DescribedChange): ReactNode => (
  <>{c.fieldLabel}{c.branchAddress ? <> {'—'} {c.branchWord} <bdi dir="auto">{c.branchAddress}</bdi></> : null}</>
)

/** The rows of one business's table: added and removed show a status change, updated shows each field or branch before and after. */
export function linesOf(row: ChangedRow, t: T, lang: LabelLang): Line[] {
  // A business that comes back on an archived card was in the catalogue before: it is never labelled "not in the catalogue".
  if (row.group === 'added') return [{ what: t('rc.chg.added.what'), before: t(row.returning ? 'rc.chg.added.beforeReturning' : 'rc.chg.added.before'), after: t(row.summary === 'known' ? 'rc.chg.added.afterKnown' : 'rc.chg.added.afterReview') }]
  if (row.group === 'removed') return [{ what: t('rc.chg.removed.what'), before: t('rc.chg.removed.before'), after: t('rc.chg.removed.after') }]
  const described = (row.changes.length ? row.changes : [{ businessId: row.id, businessName: row.nameHe, changeType: 'other' as const, branch: '', before: '', after: '' }]).map((c) => describeChange(c, lang))
  return described.map((c) => ({ what: whatOf(c), before: value(c.beforeValue, c.beforeLtr), after: value(c.afterValue, c.afterLtr) }))
}

// One changed business as a Before / After table. From 640px it is a real four-column table (what changed, before, after, when the sync ran);
// below that each change stacks, with Before and After side by side, so nothing scrolls sideways. Hebrew names and addresses sit in
// <bdi dir="auto">, phone numbers, dates and English names in <bdi dir="ltr">.
export default function ChangedCard({ row, t, locale, actions, error }: { row: ChangedRow; t: T; locale: string; actions?: ChangedActions; error?: RowError }) {
  const [expanded, setExpanded] = useState(false)
  const [alsoLinked, setAlsoLinked] = useState(false)
  const itemRef = useRef<HTMLLIElement>(null)
  const mounted = useRef(false)
  // A diff just expanded below the fold: scroll enough to show its end.
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    if (expanded) scrollRevealIntoView(itemRef.current, 'nearest')
  }, [expanded])
  const lang: LabelLang = locale === 'he' ? 'he' : 'en'
  const dir = lang === 'he' ? 'rtl' : 'ltr'
  const all = linesOf(row, t, lang)
  const lines = expanded ? all : all.slice(0, COMPACT_LINES)
  const hidden = all.length - lines.length
  const name = lang === 'he' || !row.nameEn ? row.nameHe : row.nameEn
  const other = lang === 'he' ? row.nameEn : row.nameEn ? row.nameHe : ''
  const when = <>{t(row.source === 'manual' ? 'rc.changed.manual' : 'rc.changed.nightly')} {'·'} {ltr(formatIsraeliDateTime(row.at))}</>
  const th = 'bg-adm-raised px-3 py-2 text-start text-xs font-semibold text-adm-muted'
  const td = 'border-t border-adm-line px-3 py-2.5 align-top text-[13px] leading-5 text-adm-text break-words'
  return (
    <li ref={itemRef} dir={dir} className="scroll-mb-6 scroll-mt-24 px-4 py-3" data-testid="changed-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-sm font-semibold text-adm-text"><bdi dir="auto">{name}</bdi></p>
          {other && other !== name ? <p className="text-xs text-adm-muted"><bdi dir="auto">{other}</bdi></p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={STATE_BADGE[row.state].tone}>
            {(() => { const { Icon } = STATE_BADGE[row.state]; return <Icon className="size-3.5" strokeWidth={1.75} aria-hidden="true" /> })()}
            {row.state === 'reviewed' ? t(`rc.changed.status.${row.status}` as 'rc.changed.status.approved') : row.state === 'new_business' && row.returning ? t('rc.rv.badge.returning') : t(`rc.rv.badge.${row.state}` as 'rc.rv.badge.noted')}
          </StatusBadge>
        </div>
      </div>
      {row.chain && (
        <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-adm-info">
          <Link2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          {t('rc.rv.linked', { parent: isolateLtr(lang === 'he' ? row.chain.parent : row.chain.parentEn || row.chain.parent) })}
        </p>
      )}
      {row.branchDiff ? <BranchDiffView diff={row.branchDiff} t={t} rtl={dir === 'rtl'} /> : null}
      {row.branchDiff === null && row.state === 'branch_removal' ? (
        <p className="mt-2.5 flex items-start gap-2 rounded-xl border border-adm-line px-3 py-2.5 text-[13px] text-adm-muted"><Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />{t('rc.bd.cardMissing')}</p>
      ) : null}
      {row.cardMissing ? <p className="mt-1.5 text-xs text-adm-muted">{t('rc.bd.settledMissing')}</p> : null}
      {row.settledReason ? <p className="mt-1.5 text-xs text-adm-muted" data-testid="settled-reason">{t(`rc.chg.settled.${row.settledReason}` as 'rc.chg.settled.duplicate')}</p> : null}
      {row.nights && row.nights > 1 ? <p className="mt-1.5 text-xs text-adm-muted" data-testid="changed-nights">{t('rc.chg.nights')} {count(row.nights)}</p> : null}
      {row.branchDiff ? null : <>
      <table className="mt-2.5 hidden w-full table-fixed border-collapse overflow-hidden rounded-xl border border-adm-line sm:table">
        <thead>
          <tr>
            <th scope="col" className={`${th} w-[34%]`}>{t('rc.chg.what')}</th>
            <th scope="col" className={`${th} w-[20%]`}>{t('rc.chg.before')}</th>
            <th scope="col" className={`${th} w-[24%]`}>{t('rc.chg.after')}</th>
            <th scope="col" className={`${th} w-[22%]`}>{t('rc.chg.when')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td className={td}>{l.what}</td>
              <td className={td}>{l.before}</td>
              <td className={`${td} font-semibold`}>{l.after}</td>
              {i === 0 ? <td rowSpan={lines.length} className={`${td} text-xs text-adm-muted`}>{when}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2.5 space-y-2 sm:hidden">
        {lines.map((l, i) => (
          <div key={i} className="rounded-xl border border-adm-line px-3 py-2.5 text-[13px] leading-5 text-adm-text">
            <p className="break-words font-semibold">{l.what}</p>
            <div className="mt-1.5 grid grid-cols-2 gap-3">
              <div><p className="text-xs text-adm-muted">{t('rc.chg.before')}</p><p className="break-words">{l.before}</p></div>
              <div><p className="text-xs text-adm-muted">{t('rc.chg.after')}</p><p className="break-words font-semibold">{l.after}</p></div>
            </div>
          </div>
        ))}
        <p className="text-xs text-adm-muted">{t('rc.chg.when')}: {when}</p>
      </div>
      {hidden > 0 || expanded ? (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="mt-2 inline-flex min-h-11 items-center text-[13px] font-semibold text-adm-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent">
          {expanded ? t('rc.rv.showLess') : t('rc.rv.showAll', { n: all.length })}
        </button>
      ) : null}
      </>}
      {row.branchDiff ? <p className="mt-2 text-xs text-adm-muted">{t('rc.chg.when')}: {when}</p> : null}
      {actions && row.state !== 'reviewed' && <Actions row={row} t={t} actions={actions} alsoLinked={alsoLinked} onAlso={setAlsoLinked} />}
      {error && actions ? <InlineError error={error} t={t} onDismiss={() => actions.onDismissError?.(row.id)} busy={actions.busy} /> : null}
      {row.omitted > 0 ? <p className="mt-1.5 text-xs text-adm-muted">{t('rc.chg.omitted', { shown: lines.length, total: lines.length + row.omitted })}</p> : null}
    </li>
  )
}

function Actions({ row, t, actions, alsoLinked, onAlso }: { row: ChangedRow; t: T; actions: ChangedActions; alsoLinked: boolean; onAlso: (v: boolean) => void }) {
  const linked = row.linkedIds ?? []
  const also = alsoLinked ? linked : []
  const decide = (action: 'approve' | 'dismiss') => actions.onDecide(row, action, also)
  const labels: Record<'new_business' | 'business_closed' | 'branch_removal', [string, string]> = {
    new_business: [t(row.summary === 'known' ? 'rc.rv.publish' : 'rc.rv.stage'), t('rc.rv.ignore')],
    business_closed: [t('rc.rv.archive'), t('rc.rv.keepLive')],
    branch_removal: [t('rc.rv.removeBranches'), t('rc.rv.keepBranches')],
  }
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-adm-line pt-3">
      {linked.length > 0 && (
        <label className="flex min-h-11 items-center gap-2.5 text-[13px] text-adm-text-2">
          <input type="checkbox" className="size-4 accent-[var(--adm-accent)]" checked={alsoLinked} onChange={(e) => onAlso(e.target.checked)} disabled={actions.busy} />
          {t('rc.rv.alsoLinked', { n: linked.length })}
        </label>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        {isDecisionState(row.state) ? (
          <>
            <button type="button" className={`${PRIMARY_BUTTON} w-full sm:w-auto`} disabled={actions.busy} onClick={() => decide('approve')}>{labels[row.state as keyof typeof labels][0]}</button>
            <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} disabled={actions.busy} onClick={() => decide('dismiss')}>{labels[row.state as keyof typeof labels][1]}</button>
          </>
        ) : (
          <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} disabled={actions.busy} onClick={() => actions.onReview([row.id, ...also], row.id)}>
            <Check className="size-4" strokeWidth={1.75} aria-hidden="true" />
            {t('rc.rv.markReviewed')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Branches shown before "Show all X branches" in each list. */
export const BRANCH_PREVIEW = 4

const count = (n: number) => <bdi dir="ltr" className="tabular-nums">{n}</bdi>

/** What approving a branch removal does, in plain words: how many branches the card has now and after, then which leave and which stay. */
export function BranchDiffView({ diff, t, rtl = false }: { diff: NonNullable<ChangedRow['branchDiff']>; t: T; rtl?: boolean }) {
  const after = diff.remaining.length
  return (
    <div className="mt-2.5 space-y-2.5 rounded-xl border border-adm-line p-3" data-testid="branch-diff">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-adm-text">
        <span>{t('rc.bd.now')} <strong className="font-semibold">{count(diff.current)} {t('rc.branches')}</strong></span>
        {/* The arrow leads the "after" part, so a wrapped line starts with it; it points right in English and left in Hebrew (from the card's own language, not an rtl: variant). */}
        <span className="inline-flex items-center gap-2">
          <ArrowRight className={`size-3.5 shrink-0 text-adm-muted ${rtl ? '-scale-x-100' : ''}`} strokeWidth={1.75} aria-hidden="true" />
          <span>{t('rc.bd.after')} <strong className="font-semibold">{count(after)} {t('rc.branches')}</strong></span>
        </span>
      </p>
      <div className="grid items-start gap-2.5 sm:grid-cols-2">
        <BranchList title={t('rc.bd.removed', { n: isolateLtr(String(diff.removed.length)) })} items={diff.removed} tone="remove" t={t} />
        <BranchList title={t('rc.bd.remaining', { n: isolateLtr(String(after)) })} items={diff.remaining} tone="keep" t={t} />
      </div>
    </div>
  )
}

function BranchList({ title, items, tone, t }: { title: string; items: string[]; tone: 'remove' | 'keep'; t: T }) {
  const [open, setOpen] = useState(false)
  const shown = open ? items : items.slice(0, BRANCH_PREVIEW)
  const Icon = tone === 'remove' ? Minus : MapPin
  return (
    <div className={`min-w-0 rounded-lg border px-3 py-2 ${tone === 'remove' ? 'border-adm-danger-line/70 bg-adm-danger-soft/50' : 'border-adm-line bg-adm-raised/60'}`}>
      <p className={`text-xs font-semibold ${tone === 'remove' ? 'text-adm-danger' : 'text-adm-text-2'}`}>{title}</p>
      {items.length === 0 ? (
        <p className="mt-1 text-[13px] text-adm-muted">{t('rc.bd.none')}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {shown.map((b, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[13px] leading-5 text-adm-text">
              <Icon className={`mt-0.5 size-3.5 shrink-0 ${tone === 'remove' ? 'text-adm-danger' : 'text-adm-muted'}`} strokeWidth={1.75} aria-hidden="true" />
              <bdi dir="auto" className="min-w-0 break-words">{b}</bdi>
            </li>
          ))}
        </ul>
      )}
      {items.length > BRANCH_PREVIEW ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="mt-1 inline-flex min-h-11 items-center text-[13px] font-semibold text-adm-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent">
          {open ? t('rc.rv.showLess') : t('rc.bd.showAll', { n: isolateLtr(String(items.length)) })}
        </button>
      ) : null}
    </div>
  )
}

/** The failure of an action on this card, right under its buttons: what went wrong in plain words, Retry and Dismiss. */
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
