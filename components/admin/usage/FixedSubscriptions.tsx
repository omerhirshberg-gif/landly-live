'use client'

import { useState } from 'react'
import Alert from '@/components/admin/Alert'
import Card from '@/components/admin/Card'
import { ButtonSpinner } from '@/components/admin/FormSection'
import { ADMIN_INPUT, ADMIN_SELECT, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/admin/formStyles'
import FreeTierMeter from '@/components/admin/usage/FreeTierMeter'
import { adminFetch } from '@/lib/admin/adminSession'
import { useAdminT } from '@/lib/admin/translations'
import { MAX_AMOUNT } from '@/lib/usage/fixedSubscriptions'
import { formatCount, formatIls, type Currency } from '@/lib/usage/pricing'
import { meterStatus, type FixedLine, type UsageReport } from '@/lib/usage/usageReport'

// "Fixed Subscriptions & Platform Tiers": Vercel Pro (with its live credit
// meter), Resend and Tranzila. Each row's monthly price is editable here and
// stored in system_config/fixed_subscriptions; Tranzila's setup fee and
// per-payment rates stay code constants (lib/usage/pricing.ts).

const ICONS = { subscription: 'fa-cloud', resend: 'fa-envelope', tranzila: 'fa-credit-card' } as const

const priceText = (price: NonNullable<FixedLine['price']>) =>
  price.currency === 'USD' ? `$${price.amount.toFixed(2)}` : formatIls(price.amount)

const usdText = (value: number) => `$${value.toFixed(2)}`

function VercelDetail({ line }: { line: FixedLine }) {
  const { t, locale } = useAdminT()
  const meter = line.vercel!
  if (meter.state !== 'live') {
    return (
      <>
        <span className="block font-medium text-adm-text-2">{t(meter.state === 'unreachable' ? 'usage.fixed.vercelUnavailable' : 'usage.fixed.vercelOff')}</span>
        {meter.state === 'unreachable' && <span className="block">{t('usage.fixed.vercelUnreachable')}</span>}
      </>
    )
  }
  const { includedUsedUsd: used, includedLimitUsd: limit, overageUsd: over, fetchedAt } = meter.snapshot
  const synced = new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: locale === 'he' ? 'numeric' : 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(fetchedAt))
  return (
    <>
      <span className="block font-medium text-adm-text-2">
        <bdi dir="ltr" className="tabular-nums">{usdText(used)} / {usdText(limit)}</bdi> {t('usage.fixed.vercelCredit')} · <bdi dir="ltr" className={`tabular-nums ${over > 0 ? 'text-adm-warn' : ''}`}>{usdText(over)}</bdi> {t('usage.fixed.vercelOverage')}
      </span>
      {limit > 0 && <FreeTierMeter service={line.label} coverage={used / limit} status={meterStatus(used / limit, over)} />}
      <span className="mt-1 block">
        {t('usage.fixed.vercelSynced')} <bdi dir="ltr" className="tabular-nums">{synced}</bdi>
      </span>
    </>
  )
}

function Editor({ line, report, onSaved, onClose }: { line: FixedLine; report: UsageReport; onSaved: (service: string) => void; onClose: () => void }) {
  const { t } = useAdminT()
  const [amount, setAmount] = useState(String(line.plan.amount))
  const [currency, setCurrency] = useState<Currency>(line.plan.currency)
  const [active, setActive] = useState(line.plan.active)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const value = Number(amount)
    if (!amount.trim() || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) return setError(t('usage.fixed.invalid'))
    setSaving(true)
    setError(null)
    // The whole list is saved: the other subscriptions as the page shows them, this one as edited.
    const items = report.fixed.lines
      // Resend and Tranzila join the list once a price is saved for them; until then they keep their built-in defaults.
      .filter((other) => other.id === line.id || other.kind === 'subscription' || other.plan.stored)
      .map((other) => ({ id: other.id, label: other.label, ...(other.id === line.id ? { amount: value, currency, active } : { amount: other.plan.amount, currency: other.plan.currency, active: other.plan.active }) }))
    try {
      const res = await adminFetch('/api/admin/system/costs/subscriptions', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) })
      if (!res.ok) throw new Error()
      onSaved(line.label)
    } catch {
      setError(t('usage.fixed.failed'))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-3 space-y-3 rounded-xl border border-adm-line/80 bg-adm-sunken p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`fx-amount-${line.id}`} className="mb-1.5 block text-sm font-medium text-adm-text">
            {t('usage.fixed.amount')}
          </label>
          <input id={`fx-amount-${line.id}`} dir="ltr" type="number" inputMode="decimal" min={0} max={MAX_AMOUNT} step="0.01" className={`${ADMIN_INPUT} tabular-nums`} value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
        <div>
          <label htmlFor={`fx-currency-${line.id}`} className="mb-1.5 block text-sm font-medium text-adm-text">
            {t('usage.fixed.currency')}
          </label>
          <select id={`fx-currency-${line.id}`} className={ADMIN_SELECT} value={currency} onChange={(event) => setCurrency(event.target.value as Currency)}>
            <option value="USD">USD ($)</option>
            <option value="ILS">ILS (₪)</option>
          </select>
        </div>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-adm-text">
        <input type="checkbox" className="h-5 w-5 accent-[var(--adm-accent,#2563eb)]" checked={active} onChange={(event) => setActive(event.target.checked)} />
        {t('usage.fixed.active')}
      </label>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" className={`${PRIMARY_BUTTON} w-full sm:w-auto`} disabled={saving}>
          {saving && <ButtonSpinner />}
          {saving ? t('usage.fixed.saving') : t('usage.fixed.save')}
        </button>
        <button type="button" className={`${SECONDARY_BUTTON} w-full sm:w-auto`} onClick={onClose} disabled={saving}>
          {t('usage.fixed.cancel')}
        </button>
      </div>
    </form>
  )
}

function Row({ line, report, onSaved, readOnly }: { line: FixedLine; report: UsageReport; onSaved: (service: string) => void; readOnly: boolean }) {
  const { t } = useAdminT()
  const [editing, setEditing] = useState(false)
  const money = (value: number) => formatIls(value)

  let detail: React.ReactNode = null
  if (line.kind === 'subscription') {
    detail = line.status === 'inactive' ? t('usage.fixed.inactive') : line.vercel ? <VercelDetail line={line} /> : t('usage.fixed.planFee')
  } else if (line.kind === 'resend' && line.status === 'billed') {
    detail = (
      <span className="font-medium text-adm-text-2">
        {t('usage.fixed.resendPaid')} · <bdi dir="ltr" className="tabular-nums">{t('usage.fixed.resendSent', { used: formatCount(line.used ?? 0) })}</bdi>
      </span>
    )
  } else if (line.kind === 'resend') {
    const free = line.freeAllowance ?? 0
    detail = (
      <>
        <span className="font-medium text-adm-text-2">
          {t('usage.fixed.resendFree')} · <bdi dir="ltr" className="tabular-nums">{t('usage.fixed.resendEmails', { used: formatCount(line.used ?? 0), free: formatCount(free) })}</bdi>
        </span>
        {free > 0 && <FreeTierMeter service={line.label} coverage={(line.used ?? 0) / free} status={meterStatus((line.used ?? 0) / free, line.status === 'over' ? 1 : 0)} />}
        {line.status === 'over' && <span className="mt-1 block text-adm-warn">{t('usage.fixed.resendOver')}</span>}
      </>
    )
  } else {
    const status =
      line.status === 'notConfigured' ? (
        t('usage.fixed.tranzilaNone')
      ) : line.unavailable ? (
        t('usage.fixed.tranzilaUnavailable')
      ) : (
        <bdi dir="ltr">{t('usage.fixed.tranzilaOn', { n: formatCount(line.transactions ?? 0), volume: formatIls(line.volumeIls ?? 0) })}</bdi>
      )
    // The contract fees: the flat monthly fee, and the one-time setup fee in the month it was charged.
    const amount = (value: number) => `\u2066${formatIls(value)}\u2069`
    detail = (
      <>
        <span className="block">{status}</span>
        {(line.monthlyIls ?? 0) > 0 && <span className="block">{t('usage.fixed.tranzilaMonthly', { amount: amount(line.monthlyIls!) })}</span>}
        {(line.setupIls ?? 0) > 0 && <span className="block">{t('usage.fixed.tranzilaSetup', { amount: amount(line.setupIls!) })}</span>}
      </>
    )
  }

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-adm-sunken text-adm-text-2">
          <i className={`fa-solid ${ICONS[line.kind]}`} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p className="font-semibold text-adm-text">{line.label}</p>
              {line.price && (
                <p className="text-xs text-adm-muted">
                  <span className="tabular-nums">
                    {t('usage.fixed.perMonth', { price: `\u2066${priceText(line.price)}\u2069` })}
                    {line.price.currency === 'USD' && (
                      <>
                        {' '}
                        <bdi dir="ltr" className="tabular-nums">@ {report.fx.usdToIls.toFixed(4)}</bdi>
                      </>
                    )}
                  </span>
                </p>
              )}
            </div>
            <p className="text-lg font-extrabold tabular-nums text-adm-text">
              <bdi dir="ltr">{money(line.netIls)}</bdi>
            </p>
          </div>
          <div className="mt-1 text-xs text-adm-muted">{detail}</div>
          {!editing && !readOnly && (
            <button type="button" className={`${SECONDARY_BUTTON} mt-3 min-h-11 px-4 text-sm`} aria-label={t('usage.fixed.editAria', { service: line.label })} onClick={() => setEditing(true)}>
              <i className="fa-solid fa-pen" aria-hidden="true" />
              {t('usage.fixed.edit')}
            </button>
          )}
        </div>
      </div>
      {editing && (
        <Editor
          line={line}
          report={report}
          onClose={() => setEditing(false)}
          onSaved={(service) => {
            setEditing(false)
            onSaved(service)
          }}
        />
      )}
    </li>
  )
}

export default function FixedSubscriptions({ report, onSaved }: { report: UsageReport; onSaved: (service: string) => void }) {
  const { t } = useAdminT()
  // Plan fees are edited on Production only (its list is the one the combined view counts, and the DEV view carries none of it).
  const readOnly = report.environment !== 'prod' || report.scope === 'dev'
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="text-base font-bold text-adm-text">{t('usage.fixed.title')}</h2>
      <p className="mt-1 text-sm text-adm-text-2">{t('usage.fixed.subtitle')}</p>
      {report.environment !== 'prod' && (
        <p className="mt-3 flex items-start gap-2 text-xs text-adm-muted">
          <i className="fa-solid fa-lock mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{t('usage.manageOnProdHint')}</span>
        </p>
      )}
      {report.scope === 'dev' && <p className="mt-3 text-xs text-adm-muted">{t('usage.scope.devFixed')}</p>}
      <ul className="mt-4 divide-y divide-adm-line/80">
        {report.fixed.lines.map((line) => (
          <Row key={line.id} line={line} report={report} onSaved={onSaved} readOnly={readOnly} />
        ))}
      </ul>
    </Card>
  )
}
