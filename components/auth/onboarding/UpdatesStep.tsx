'use client'

import { useLang } from '@/lib/i18n/useLang'
import Checkbox from '../entrance/Checkbox'

// The updates card's body (app: landly-mobile/src/auth/onboarding/UpdatesStep.tsx): the optional marketing email
// opt-in, asked on its own after Sign Up, never beside the mandatory Terms consent (Israeli Communications Law §30A).
// The box starts unticked and the card's one Continue works either way, so finishing setup never needs a tick; the
// choice is saved (source 'onboarding') only when setup finishes.
export default function UpdatesStep({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useLang()
  return (
    <div className="mb-6">
      <div
        className={`flex min-h-[64px] items-center rounded-2xl border px-4 py-3.5 transition-colors duration-200 motion-reduce:transition-none ${
          checked ? 'border-brand bg-blue-50/60' : 'border-slate-200/80 bg-slate-50/60'
        }`}
      >
        <Checkbox label={<span className="leading-5">{t('signup_marketing_optin')}</span>} checked={checked} onChange={onChange} />
      </div>
      <p className="mt-3 text-center text-meta leading-[18px] text-slate-500">{t('onb_updates_note')}</p>
    </div>
  )
}
