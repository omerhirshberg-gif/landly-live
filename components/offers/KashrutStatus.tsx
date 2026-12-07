'use client'

import { BadgeCheck } from 'lucide-react'
import { useLang } from '@/lib/i18n/useLang'
import { kashrutCardLine, kashrutHeaderRow, kashrutRowText, kashrutSummary, type KashrutPart } from '@/lib/offers/kosher'

type KashrutOffer = { kosherBranchCount?: number; mehadrinBranchCount?: number; branches?: readonly unknown[] }

// A sentence's numbers stay left-to-right inside any language; its spaces don't break, so a long row wraps only between whole segments.
function Parts({ parts }: { parts: KashrutPart[] }) {
  return <>{parts.map((p, i) => ('num' in p ? <bdi key={i} dir="ltr">{p.num}</bdi> : <span key={i}>{p.text.replace(/ /g, '\u00a0')}</span>))}</>
}

/**
 * The offer header's kashrut block, between the card it accepts and the description: a soft emerald surface, flush with the title's start edge,
 * holding ONE wrapping row: a 16px badge-check, the levels in bold (mehadrin first) with their counts, and a muted tail ("· in all 48 branches",
 * "· of 30 branches"). Nothing for a business with no kosher branch. `inline` drops the surface: the same row as one of the chain header's
 * metadata lines (icon, then text, flush with the lines above and below it). Native: landly-mobile/src/components/KashrutStatus.tsx.
 */
export function KashrutStatus({ offer, inline = false, className = inline ? '' : 'my-2.5' }: { offer: KashrutOffer; inline?: boolean; className?: string }) {
  const { t } = useLang()
  const s = kashrutSummary(offer)
  if (!s) return null
  const row = kashrutHeaderRow(s, t)
  return (
    <div role="note" aria-label={kashrutRowText(row)} className={`flex items-start text-start ${inline ? 'gap-2' : 'max-w-xl gap-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2 sm:gap-2'} ${className}`}>
      <BadgeCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" strokeWidth={1.75} />
      <p aria-hidden="true" className="min-w-0 text-[13px] leading-5 sm:text-sm">
        {row.items.map((item, i) => (
          <span key={i}>
            {i > 0 && <span className="text-slate-400">{'\u00a0· '}</span>}
            {/* A level and its count never split across lines ("Kosher Mehadrin (13)"). */}
            <span className="whitespace-nowrap"><span className="font-bold text-emerald-700"><Parts parts={item.label.parts} /></span>
            {item.count && <span className="font-medium text-body">{'\u00a0'}<Parts parts={item.count.parts} /></span>}</span>
          </span>
        ))}
        {row.tail && <span className="whitespace-nowrap font-medium text-body"><span className="text-slate-400">{'\u00a0· '}</span><Parts parts={row.tail.parts} /></span>}
      </p>
    </div>
  )
}

/**
 * A business card's one kashrut line: "Kosher Mehadrin", "Kosher" or "Kosher in 4 of 7". Nothing when no branch is kosher, unless `reserve`
 * keeps its 16px slot empty, so every card in a row or grid is the same height (ChainTile).
 */
export function KashrutLine({ offer, reserve = false }: { offer: KashrutOffer; reserve?: boolean }) {
  const { t } = useLang()
  const s = kashrutSummary(offer)
  if (!s) return reserve ? <span aria-hidden="true" className="mt-1 block h-4" /> : null
  return (
    <span className="mt-1 flex h-4 items-center gap-1 text-xs font-semibold leading-4 text-emerald-700">
      <BadgeCheck aria-hidden="true" className="h-[13px] w-[13px] shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 truncate"><Parts parts={kashrutCardLine(s, t).parts} /></span>
    </span>
  )
}
