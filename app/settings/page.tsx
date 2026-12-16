'use client'

import { Accessibility, Bell, FileText, Globe, Headset, Receipt, ShieldCheck, ShieldUser, Trash2 } from 'lucide-react'
import SettingsPageShell from '@/components/settings/SettingsPageShell'
import SettingsRow, { SettingsGroup } from '@/components/settings/SettingsRow'
import { fromSettingsHref } from '@/components/settings/BackToSettings'
import { useLang } from '@/lib/i18n/useLang'
import { LANGUAGES } from '@/lib/i18n/languages'
import { useAuth } from '@/lib/firebase/useAuth'
import { useMemberProfile } from '@/lib/firebase/useMemberProfile'
import { useOnboardingGuard } from '@/components/auth/useOnboardingGuard'
import { originLabel } from '@/lib/profile/countryOfOrigin'
import { APP_VERSION } from '@/lib/config'
import { TERMS_CANCELLATION_ID } from '@/lib/legal/termsSections'

// Settings, reached from the drawer's Settings link and the avatar menu.
// Everyone gets Language & Region and Help & legal (Support, Terms,
// Privacy, the version); signed-in members also get Notifications, Privacy & Security and
// the Danger zone's Delete Account request. Every row opens its own page
// (/settings/language-region, /settings/privacy-security,
// /settings/delete-account), never a sheet or dialog. No Sign Out here: it
// lives in the drawer and the avatar menu. Support, Terms and Privacy open
// with ?from=settings, so they show a Back to Settings button (BackToSettings.tsx).
export default function SettingsPage() {
  const { t, lang } = useLang()
  const { user: authUser, loading } = useAuth()
  // A member mid-onboarding is sent back to the wizard; until that's settled
  // the page shows only what guests see.
  const held = useOnboardingGuard()
  const user = held ? null : authUser
  const { profile } = useMemberProfile(user)

  const currentLang = LANGUAGES.find((l) => l.code === lang)?.label ?? lang
  const origin = profile ? originLabel(profile.countryOfOrigin, lang) : null

  return (
    <SettingsPageShell title={t('nav_settings_heading')}>
      <SettingsGroup id="settings-prefs" title={t('settings_group_prefs')}>
        <SettingsRow
          icon={Globe}
          title={t('nav_lang_region')}
          subtitle={origin ? `${currentLang} · ${origin}` : currentLang}
          href="/settings/language-region"
        />
        {user && <SettingsRow icon={Bell} title={t('notif_title')} subtitle={t('notif_row_sub')} href="/settings/notifications" />}
      </SettingsGroup>

      {user && (
        <SettingsGroup id="settings-account" title={t('settings_group_account')}>
          <SettingsRow icon={ShieldCheck} title={t('nav_security')} subtitle={t('nav_security_sub')} href="/settings/privacy-security" />
        </SettingsGroup>
      )}

      <SettingsGroup id="settings-help" title={t('settings_group_help')}>
        <SettingsRow icon={Headset} title={t('nav_support_title')} subtitle={t('nav_support_sub')} href={fromSettingsHref('/support')} />
        <SettingsRow icon={FileText} title={t('nav_terms_link')} href={fromSettingsHref('/terms')} />
        <SettingsRow icon={ShieldUser} title={t('nav_privacy_link')} href={fromSettingsHref('/privacy')} />
        <SettingsRow icon={Accessibility} title={t('nav_accessibility')} href={fromSettingsHref('/accessibility')} />
        <SettingsRow icon={Receipt} title={t('legal_cancel_link')} href={`${fromSettingsHref('/terms')}#${TERMS_CANCELLATION_ID}`} />
      </SettingsGroup>

      {user && (
        <SettingsGroup id="settings-danger" title={t('settings_group_danger')}>
          <SettingsRow icon={Trash2} title={t('del_row_title')} subtitle={t('del_row_sub')} href="/settings/delete-account" destructive />
        </SettingsGroup>
      )}

      {/* Signed-out visitors land here too (the drawer links it); the account rows wait for auth to settle */}
      {(loading || held) && <div className="h-24" aria-hidden="true" />}

      <p className="mt-2 text-center text-xs text-slate-500">
        <bdi>GoLandly</bdi> · {t('nav_version')} <bdi>{APP_VERSION}</bdi>
      </p>
    </SettingsPageShell>
  )
}
