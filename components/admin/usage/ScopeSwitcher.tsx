import { PRODUCTION_FIREBASE_PROJECT_ID, STAGING_FIREBASE_PROJECT_ID } from '@/lib/firebase/envGuard'
import { useAdminT, type AdminKey } from '@/lib/admin/translations'
import { isSourceLive, USAGE_SCOPES, type UsageReport, type UsageScope } from '@/lib/usage/usageReport'

// The three views of /admin/system/costs: both environments added up and priced once (default), or one environment priced on its own. A
// segmented radio group (arrow keys move the choice) whose targets are 48px tall; spacing is logical, so it mirrors in Hebrew.

const LABELS = { combined: 'usage.scope.combined', prod: 'usage.scope.prod', dev: 'usage.scope.dev' } as const satisfies Record<UsageScope, AdminKey>

// Beneath each name, in its own left-to-right line so parentheses and hyphens never reorder inside Hebrew text.
const SUBTITLE = { combined: 'PROD + DEV', prod: PRODUCTION_FIREBASE_PROJECT_ID, dev: STAGING_FIREBASE_PROJECT_ID } as const

export function ScopeSwitcher({ scope, onChange, disabled }: { scope: UsageScope; onChange: (scope: UsageScope) => void; disabled?: boolean }) {
  const { t } = useAdminT()
  const move = (event: React.KeyboardEvent, index: number) => {
    // Arrow keys follow the reading direction: right is "next" in English, "previous" in Hebrew.
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft'
    const step = event.key === forward || event.key === 'ArrowDown' ? 1 : event.key === backward || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = USAGE_SCOPES[(index + step + USAGE_SCOPES.length) % USAGE_SCOPES.length]!
    onChange(next)
    ;(event.currentTarget.parentElement?.querySelector(`[data-scope="${next}"]`) as HTMLElement | null)?.focus()
  }
  return (
    <div role="radiogroup" aria-label={t('usage.scope.label')} className="grid w-full grid-cols-3 gap-1 rounded-2xl border border-adm-line/80 bg-adm-sunken p-1 sm:w-fit sm:min-w-[34rem]">
      {USAGE_SCOPES.map((value, index) => {
        const active = value === scope
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            data-scope={value}
            tabIndex={active ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(value)}
            onKeyDown={(event) => move(event, index)}
            className={`min-h-12 rounded-xl px-2 py-2 text-xs font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-accent/60 sm:px-4 sm:text-sm ${
              active ? 'bg-adm-surface text-adm-text shadow-sm ring-1 ring-adm-line/80' : 'text-adm-text-2 hover:bg-adm-raised hover:text-adm-text'
            }`}
          >
            <span className="block">{t(LABELS[value])}</span>
            <bdi dir="ltr" className="mt-0.5 block text-[11px] font-medium opacity-70 sm:text-xs">
              {SUBTITLE[value]}
            </bdi>
          </button>
        )
      })}
    </div>
  )
}

/** "PROD + DEV connected" when both sides were read, else why the other side is missing. */
export function SourcePill({ report }: { report: UsageReport }) {
  const { t } = useAdminT()
  const both = isSourceLive(report.sources.prod) && isSourceLive(report.sources.dev)
  const off = !both && (report.sources.prod.status === 'unconfigured' || report.sources.dev.status === 'unconfigured')
  const tone = both ? 'border-adm-ok-line bg-adm-ok-soft text-adm-ok' : off ? 'border-adm-line bg-adm-sunken text-adm-text-2' : 'border-adm-warn-line bg-adm-warn-soft text-adm-warn'
  const icon = both ? 'fa-link' : 'fa-link-slash'
  const label = both ? t('usage.source.both') : off ? t('usage.source.peerOff') : t('usage.source.peerDown')
  return (
    <span role="status" className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-bold ${tone}`}>
      <i className={`fa-solid ${icon}`} aria-hidden="true" />
      <bdi>{label}</bdi>
    </span>
  )
}
