'use client'

import { Share, Smartphone, SquarePlus, type LucideIcon } from 'lucide-react'
import type { TranslationKey } from '@/lib/i18n/translations'
import { useLang } from '@/lib/i18n/useLang'

const STEPS: { icon: LucideIcon; key: TranslationKey }[] = [
  { icon: Share, key: 'notif_push_install_step1' },
  { icon: SquarePlus, key: 'notif_push_install_step2' },
  { icon: Smartphone, key: 'notif_push_install_step3' },
]

// How to get push in Safari on iPhone and iPad, which only offers it to a site opened from the Home Screen. Shown in
// place of the switch, in Settings and on the onboarding card.
export default function PushInstallSteps({ className = '' }: { className?: string }) {
  const { t } = useLang()
  return (
    <div className={className}>
      <p className="text-meta text-slate-600">{t('notif_push_install')}</p>
      <ol className="mt-3 grid gap-2.5">
        {STEPS.map(({ icon: Icon, key }) => (
          <li key={key} className="flex items-center gap-3">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-brand">
              <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 text-meta font-semibold text-slate-700">{t(key)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
