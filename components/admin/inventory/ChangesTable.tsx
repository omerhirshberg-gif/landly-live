'use client'

import { Fragment, type ReactNode } from 'react'
import { Archive, ArrowLeftRight, CirclePlus, MapPinOff, PenLine, RotateCcw, type LucideIcon } from 'lucide-react'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import type { LabelLang } from '@/lib/inventory/raayonitChangeLabels'
import type { ChangedRow } from '@/lib/inventory/raayonitChangedList'
import { InlineError, linesOf, type RowError } from '@/components/admin/inventory/ChangedCard'
import { useAdminT } from '@/lib/admin/translations'
import { PRIMARY_BUTTON } from '@/components/admin/formStyles'

type T = ReturnType<typeof useAdminT>['t']

// The sync's changes as one table: business, change, before, after, when the sync found it, and the action. From 640px it is a real table (a business
// with several changed lines spans them); below that each business stacks, Before and After side by side, so nothing scrolls sideways. One primary
// action, Approve, applies the change to the catalogue; a quiet Ignore hides it until Raayonit's content for it changes. Hebrew names and addresses sit
// in <bdi dir="auto">, numbers, dates and phones in <bdi dir="ltr">. Only monochrome line icons, no badges.

export interface TableActions {
  busy: boolean
  onApprove: (row: ChangedRow) => void
  onIgnore: (row: ChangedRow) => void
  onDismissError: (id: string) => void
}

const KIND_ICON: Record<string, LucideIcon> = { added: CirclePlus, returning: RotateCcw, removed: Archive, branches_removed: MapPinOff, updated: PenLine, method_changed: ArrowLeftRight }

/** The change type a row shows (a business coming back is "returning", not "added"). */
export const kindOf = (row: ChangedRow): string => (row.kind === 'added' && row.returning ? 'returning' : row.kind)

/** The before/after lines of a row, as approving it leaves the catalogue. */
export function tableLinesOf(row: ChangedRow, t: T, lang: LabelLang): { what: ReactNode; before: ReactNode; after: ReactNode }[] {
  if (row.group === 'added') return [{ what: t('rc.chg.added.what'), before: t(row.returning ? 'rc.chg.added.beforeReturning' : 'rc.chg.added.before'), after: t('rc.tbl.afterPublish') }]
  if (row.group === 'removed') return [{ what: t('rc.chg.removed.what'), before: t('rc.chg.removed.before'), after: t('rc.tbl.afterArchive') }]
  return linesOf(row, t, lang)
}

const ltr = (s: string) => <bdi dir="ltr" className="whitespace-nowrap tabular-nums">{s}</bdi>

function Name({ row, lang }: { row: ChangedRow; lang: LabelLang }) {
  const name = lang === 'he' || !row.nameEn ? row.nameHe : row.nameEn
  const other = lang === 'he' ? row.nameEn : row.nameEn ? row.nameHe : ''
  return (
    <>
      <span className="block font-semibold text-adm-text"><bdi dir="auto">{name}</bdi></span>
      {other && other !== name ? <span className="block text-xs text-adm-muted"><bdi dir="auto">{other}</bdi></span> : null}
    </>
  )
}

function Kind({ row, t }: { row: ChangedRow; t: T }) {
  const k = kindOf(row)
  const Icon = KIND_ICON[k] ?? PenLine
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-adm-text-2">
      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {t(`rc.tbl.kind.${k}` as 'rc.tbl.kind.added')}
    </span>
  )
}

function Notes({ row, t }: { row: ChangedRow; t: T }) {
  return (
    <>
      {row.nights && row.nights > 1 ? <span className="mt-1 block text-xs text-adm-muted" data-testid="changed-nights">{t('rc.chg.nights')} <bdi dir="ltr" className="tabular-nums">{row.nights}</bdi></span> : null}
      {row.settledReason ? <span className="mt-1 block text-xs text-adm-muted" data-testid="settled-reason">{t(`rc.chg.settled.${row.settledReason}` as 'rc.chg.settled.duplicate')}</span> : null}
      {row.cardMissing ? <span className="mt-1 block text-xs text-adm-muted">{t('rc.bd.settledMissing')}</span> : null}
    </>
  )
}

function Action({ row, t, actions }: { row: ChangedRow; t: T; actions?: TableActions }) {
  if (!actions) return <span className="text-xs text-adm-muted">{t(`rc.changed.status.${row.status}` as 'rc.changed.status.approved')}</span>
  return (
    <span className="flex flex-col items-stretch gap-1 sm:items-start">
      <button type="button" className={`${PRIMARY_BUTTON} min-h-11 w-full sm:w-auto`} disabled={actions.busy} onClick={() => actions.onApprove(row)} data-testid="approve">{t('rc.tbl.approve')}</button>
      <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-lg px-2 text-[13px] text-adm-muted underline-offset-4 hover:text-adm-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent disabled:opacity-50 sm:justify-start" disabled={actions.busy} onClick={() => actions.onIgnore(row)} data-testid="ignore">{t('rc.tbl.ignore')}</button>
    </span>
  )
}

export default function ChangesTable({ rows, actions, errors = {}, testId = 'changes-table' }: { rows: readonly ChangedRow[]; actions?: TableActions; errors?: Record<string, RowError>; testId?: string }) {
  const { t, locale } = useAdminT()
  const lang: LabelLang = locale === 'he' ? 'he' : 'en'
  const th = 'bg-adm-raised px-3 py-2 text-start text-xs font-semibold text-adm-muted'
  const td = 'border-t border-adm-line px-3 py-2.5 align-top text-[13px] leading-5 text-adm-text break-words'
  const when = (row: ChangedRow) => <span className="text-xs text-adm-muted">{t(row.source === 'manual' ? 'rc.changed.manual' : 'rc.changed.nightly')} {ltr(formatIsraeliDateTime(row.at))}</span>
  return (
    <div data-testid={testId}>
      <table className="hidden w-full table-fixed border-collapse overflow-hidden rounded-2xl border border-adm-line bg-adm-surface sm:table">
        <thead>
          <tr>
            <th scope="col" className={`${th} w-[19%]`}>{t('rc.tbl.business')}</th>
            <th scope="col" className={`${th} w-[23%]`}>{t('rc.chg.what')}</th>
            <th scope="col" className={`${th} w-[16%]`}>{t('rc.chg.before')}</th>
            <th scope="col" className={`${th} w-[16%]`}>{t('rc.chg.after')}</th>
            <th scope="col" className={`${th} w-[13%]`}>{t('rc.chg.when')}</th>
            <th scope="col" className={`${th} w-[13%]`}>{actions ? t('rc.tbl.action') : t('rc.tbl.status')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const lines = tableLinesOf(row, t, lang)
            const span = lines.length
            return (
              <Fragment key={row.id}>
                {lines.map((l, i) => (
                  <tr key={i} data-testid={i === 0 ? 'changes-row' : undefined}>
                    {i === 0 ? <td rowSpan={span} className={td}><Name row={row} lang={lang} /><span className="mt-1 block"><Kind row={row} t={t} /></span><Notes row={row} t={t} /></td> : null}
                    <td className={td}>{l.what}</td>
                    <td className={td}>{l.before}</td>
                    <td className={`${td} font-semibold`}>{l.after}</td>
                    {i === 0 ? <td rowSpan={span} className={td}>{when(row)}</td> : null}
                    {i === 0 ? <td rowSpan={span} className={td}><Action row={row} t={t} actions={actions} /></td> : null}
                  </tr>
                ))}
                {errors[row.id] && actions ? <tr><td colSpan={6} className="px-3 pb-3"><InlineError error={errors[row.id]!} t={t} busy={actions.busy} onDismiss={() => actions.onDismissError(row.id)} /></td></tr> : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      <ul className="space-y-2.5 sm:hidden">
        {rows.map((row) => (
          <li key={row.id} className="rounded-2xl border border-adm-line bg-adm-surface px-4 py-3" data-testid="changes-item">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 text-sm"><Name row={row} lang={lang} /></div>
              <Kind row={row} t={t} />
            </div>
            <Notes row={row} t={t} />
            {tableLinesOf(row, t, lang).map((l, i) => (
              <div key={i} className="mt-2.5 rounded-xl border border-adm-line px-3 py-2.5 text-[13px] leading-5 text-adm-text">
                <p className="break-words font-semibold">{l.what}</p>
                <div className="mt-1.5 grid grid-cols-2 gap-3">
                  <div><p className="text-xs text-adm-muted">{t('rc.chg.before')}</p><p className="break-words">{l.before}</p></div>
                  <div><p className="text-xs text-adm-muted">{t('rc.chg.after')}</p><p className="break-words font-semibold">{l.after}</p></div>
                </div>
              </div>
            ))}
            <p className="mt-2">{when(row)}</p>
            <div className="mt-2.5 border-t border-adm-line pt-2.5"><Action row={row} t={t} actions={actions} /></div>
            {errors[row.id] && actions ? <InlineError error={errors[row.id]!} t={t} busy={actions.busy} onDismiss={() => actions.onDismissError(row.id)} /> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
