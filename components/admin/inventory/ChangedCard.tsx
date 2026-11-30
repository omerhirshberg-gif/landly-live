'use client'

import type { ReactNode } from 'react'
import { formatIsraeliDateTime } from '@/lib/admin/formatDate'
import { describeChange, type DescribedChange, type LabelLang } from '@/lib/inventory/raayonitChangeLabels'
import type { ChangedRow } from '@/lib/inventory/raayonitChangedList'
import { useAdminT } from '@/lib/admin/translations'
import StatusBadge from '@/components/admin/StatusBadge'

type T = ReturnType<typeof useAdminT>['t']

const GROUP_TONE = { added: 'emerald', removed: 'slate', updated: 'blue' } as const
const GROUP_ICON = { added: 'fa-circle-plus', removed: 'fa-box-archive', updated: 'fa-pen' } as const

interface Line { what: ReactNode; before: ReactNode; after: ReactNode }

const ltr = (s: string) => <bdi dir="ltr" className="whitespace-nowrap tabular-nums">{s}</bdi>
const value = (v: string, isLtr: boolean) => (isLtr ? ltr(v) : v)
const whatOf = (c: DescribedChange): ReactNode => (
  <>{c.fieldLabel}{c.branchAddress ? <> {'—'} {c.branchWord} <bdi dir="auto">{c.branchAddress}</bdi></> : null}</>
)

/** The rows of one business's table: added and removed show a status change, updated shows each field or branch before and after. */
export function linesOf(row: ChangedRow, t: T, lang: LabelLang): Line[] {
  if (row.group === 'added') return [{ what: t('rc.chg.added.what'), before: t('rc.chg.added.before'), after: t(row.summary === 'known' ? 'rc.chg.added.afterKnown' : 'rc.chg.added.afterReview') }]
  if (row.group === 'removed') return [{ what: t('rc.chg.removed.what'), before: t('rc.chg.removed.before'), after: t('rc.chg.removed.after') }]
  const described = (row.changes.length ? row.changes : [{ businessId: row.id, businessName: row.nameHe, changeType: 'other' as const, branch: '', before: '', after: '' }]).map((c) => describeChange(c, lang))
  return described.map((c) => ({ what: whatOf(c), before: value(c.beforeValue, c.beforeLtr), after: value(c.afterValue, c.afterLtr) }))
}

// One changed business as a Before / After table. From 640px it is a real four-column table (what changed, before, after, when the sync ran);
// below that each change stacks, with Before and After side by side, so nothing scrolls sideways. Hebrew names and addresses sit in
// <bdi dir="auto">, phone numbers, dates and English names in <bdi dir="ltr">.
export default function ChangedCard({ row, t, locale }: { row: ChangedRow; t: T; locale: string }) {
  const lang: LabelLang = locale === 'he' ? 'he' : 'en'
  const dir = lang === 'he' ? 'rtl' : 'ltr'
  const lines = linesOf(row, t, lang)
  const name = lang === 'he' || !row.nameEn ? row.nameHe : row.nameEn
  const other = lang === 'he' ? row.nameEn : row.nameEn ? row.nameHe : ''
  const when = <>{t(row.source === 'manual' ? 'rc.changed.manual' : 'rc.changed.nightly')} {'·'} {ltr(formatIsraeliDateTime(row.at))}</>
  const th = 'bg-adm-raised px-3 py-2 text-start text-xs font-semibold text-adm-muted'
  const td = 'border-t border-adm-line px-3 py-2.5 align-top text-[13px] leading-5 text-adm-text break-words'
  return (
    <li dir={dir} className="px-4 py-3" data-testid="changed-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-sm font-semibold text-adm-text"><bdi dir="auto">{name}</bdi></p>
          {other && other !== name ? <p className="text-xs text-adm-muted"><bdi dir="auto">{other}</bdi></p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={GROUP_TONE[row.group]} icon={GROUP_ICON[row.group]}>{t(`rc.changed.${row.group}` as 'rc.changed.added')}</StatusBadge>
          <span className="text-xs font-semibold text-adm-muted">{t(`rc.changed.status.${row.status}` as 'rc.changed.status.pending')}</span>
        </div>
      </div>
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
      {row.omitted > 0 ? <p className="mt-1.5 text-xs text-adm-muted">{t('rc.chg.omitted', { shown: lines.length, total: lines.length + row.omitted })}</p> : null}
    </li>
  )
}
