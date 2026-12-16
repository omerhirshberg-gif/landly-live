'use client'

import { useState } from 'react'
import { Mail } from 'lucide-react'
import type { User } from 'firebase/auth'
import IconFrame from '@/components/ui/IconFrame'
import { requestMarketingPreference } from '@/lib/account/marketingPreferenceClient'
import { invalidateMemberProfile } from '@/lib/firebase/useMemberProfile'
import { useLang } from '@/lib/i18n/useLang'

// The marketing email switch on /settings/notifications (app: landly-mobile/src/components/MarketingToggle.tsx). The server records
// the choice and its time (app/api/account/marketing).
export default function MarketingToggle({ user, optIn }: { user: User; optIn: boolean | null }) {
  const { t } = useLang()
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const on = chosen ?? optIn ?? false

  const toggle = async () => {
    const next = !on
    setSaving(true)
    setFailed(false)
    setChosen(next)
    const saved = await requestMarketingPreference(() => user.getIdToken(), next)
    if (saved) invalidateMemberProfile(user.uid)
    else {
      setChosen(!next)
      setFailed(true)
    }
    setSaving(false)
  }

  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={saving || optIn === null}
        onClick={() => void toggle()}
        className="tap-target flex w-full items-center gap-3 min-h-[56px] px-4 py-3 text-start text-ink transition-colors [@media(hover:hover)]:hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:bg-slate-50 disabled:opacity-60"
      >
        <IconFrame icon={Mail} size="sm" tone="ink" />
        <span className="min-w-0 flex-1">
          <span className="block text-copy font-semibold">{t('settings_marketing_title')}</span>
          <span className="block text-meta text-slate-500">{t('settings_marketing_sub')}</span>
        </span>
        <span aria-hidden="true" className={`flex h-7 w-12 flex-shrink-0 rounded-full p-0.5 transition-colors motion-reduce:transition-none ${on ? 'justify-end bg-brand' : 'justify-start bg-slate-300'}`}>
          <span className="h-6 w-6 rounded-full bg-white shadow-sm" />
        </span>
      </button>
      {failed && <p role="alert" className="px-4 pb-3 text-meta font-semibold text-red-700">{t('settings_marketing_error')}</p>}
    </div>
  )
}
