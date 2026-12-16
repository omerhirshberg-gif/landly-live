'use client'

import { useLang } from '@/lib/i18n/useLang'
import { CONSENT_PATHS } from '@/lib/legal/consentText'

// The notice at the point of collection (Privacy Protection Law, section 11 as
// amended by Amendment 13): giving the details is voluntary, what happens
// without them, and what they're used for. The policy opens in a new tab, so
// reading it doesn't discard a half-filled form.
export default function FormPrivacyNotice() {
  const { t } = useLang()
  const [before, after = ''] = t('form_privacy_notice').split('{privacy}')
  return (
    <p data-privacy-notice="" className="text-xs leading-relaxed text-slate-500">
      {before}
      <a href={CONSENT_PATHS.privacy} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-700 underline underline-offset-2 transition-colors hover:text-brand">
        {t('nav_privacy_link')}
      </a>
      {after}
    </p>
  )
}
