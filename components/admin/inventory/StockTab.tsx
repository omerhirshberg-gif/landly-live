'use client'

import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { scrollRevealIntoView } from '@/lib/admin/scrollReveal'
import { shekels, type StockCard } from '@/lib/admin/stockCards'
import { useAdminT } from '@/lib/admin/translations'
import EmptyState from '@/components/admin/EmptyState'
import StatusBadge from '@/components/admin/StatusBadge'
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import ImportHistory from './ImportHistory'
import Rich from './Rich'
import StockAlerts from './StockAlerts'
import type { ImportBatchRow, StockAlertRow } from './useStock'

/** Stock & codes: one card per voucher value, then the imported files and the open stock alerts, both folded. */
export default function StockTab({ cards, batches, alerts, onAddCodes, onNewType, onChanged }: {
  cards: readonly StockCard[]; batches: readonly ImportBatchRow[]; alerts: readonly StockAlertRow[]
  onAddCodes: (card: StockCard) => void; onNewType: () => void; onChanged: () => Promise<void>
}) {
  const { t } = useAdminT()
  const waiting = batches.filter((b) => b.status === 'pending_approval').length
  return (
    <div>
      {cards.length === 0 ? (
        <EmptyState icon="fa-boxes-stacked" title={t('inv.raayonit.empty')} description={t('inv.raayonit.emptyBody')} action={<button type="button" className={PRIMARY_BUTTON} onClick={onNewType}>{t('inv.raayonit.new')}</button>} />
      ) : (
        <ul className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => <StockCardItem key={c.id} card={c} onAddCodes={() => onAddCodes(c)} />)}
        </ul>
      )}
      <div className="mt-6 space-y-3">
        <Fold title={t('led.tab.batches')} note={waiting > 0 ? <Rich text={t('inv.history.waiting')} vars={{ n: waiting }} /> : null} testId="import-history"><ImportHistory batches={batches} onChanged={onChanged} /></Fold>
        <Fold title={t('inv.alerts.title')} note={alerts.length > 0 ? <Rich text={t('inv.alerts.open')} vars={{ n: alerts.length }} /> : null} testId="stock-alerts"><StockAlerts alerts={alerts} cards={cards} onChanged={onChanged} /></Fold>
      </div>
    </div>
  )
}

function StockCardItem({ card, onAddCodes }: { card: StockCard; onAddCodes: () => void }) {
  const { t } = useAdminT()
  const { ledger } = card
  const rows: [string, number][] = [...(ledger ? [[t('led.status.PARTIALLY_REDEEMED'), ledger.partial], [t('led.status.CANCELLED'), ledger.cancelled]] as [string, number][] : []), [t('inv.card.linked'), card.linkedOffers]]
  return (
    <li className="rounded-2xl border border-adm-line bg-adm-surface p-5 shadow-sm" data-testid="stock-card">
      <div className="flex min-h-8 items-start justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-adm-text"><Rich text={t('inv.card.title')} vars={{ value: `₪${shekels(card.faceValueAgorot)}`, price: `₪${shekels(card.priceAgorot)}` }} /></h2>
        {card.archived ? <StatusBadge tone="slate">{t('inv.archived')}</StatusBadge>
          : card.health === 'out' ? <StatusBadge tone="rose">{t('inv.outBadge')}</StatusBadge>
          : card.health === 'low' ? <StatusBadge tone="amber">{t('inv.lowBadge')}</StatusBadge> : null}
      </div>
      <p className="mt-3 flex items-baseline gap-2 text-sm text-adm-text-2"><bdi dir="ltr" className="text-4xl font-bold leading-none tracking-tight tabular-nums text-adm-text">{card.available}</bdi>{t('inv.card.available')}</p>
      <p className="mt-3 text-sm text-adm-muted">
        {ledger ? <Rich text={t('inv.card.summary')} vars={{ delivered: card.delivered, reserved: ledger.reserved, redeemed: ledger.redeemed }} /> : <Rich text={t('inv.card.summaryPool')} vars={{ sold: card.delivered }} />}
      </p>
      <details className="group mt-1">
        <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-adm-text-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent [&::-webkit-details-marker]:hidden">
          {t('inv.card.breakdown')}<ChevronDown className="size-4 text-adm-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden="true" />
        </summary>
        <dl className="mb-3 divide-y divide-adm-line border-y border-adm-line text-sm">
          {rows.map(([label, n]) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-adm-muted">{label}</dt><dd className="font-semibold text-adm-text"><bdi dir="ltr" className="tabular-nums">{n}</bdi></dd></div>)}
        </dl>
      </details>
      <button type="button" disabled={card.archived} className={`${SECONDARY_BUTTON} mt-2 w-full`} onClick={onAddCodes}>{t('inv.raayonit.addCodes')}</button>
    </li>
  )
}

function Fold({ title, note, testId, children }: { title: string; /** Only when something waits: drawn in the warning colour. */ note: ReactNode; testId: string; children: ReactNode }) {
  return (
    <details className="group rounded-2xl border border-adm-line bg-adm-surface" data-testid={testId} onToggle={(e) => { if (e.currentTarget.open) scrollRevealIntoView(e.currentTarget) }}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 text-[15px] font-semibold text-adm-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-adm-accent [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{title}</span>
        {note && <span className="text-sm text-adm-warn">{note}</span>}
        <ChevronDown className="size-4 shrink-0 text-adm-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" strokeWidth={1.75} aria-hidden="true" />
      </summary>
      <div className="border-t border-adm-line p-4 sm:p-5">{children}</div>
    </details>
  )
}
