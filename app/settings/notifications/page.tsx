'use client'

import SettingsPageShell from '@/components/settings/SettingsPageShell'
import MarketingToggle from '@/components/settings/MarketingToggle'
import PushToggle from '@/components/settings/PushToggle'
import { SettingsGroup } from '@/components/settings/SettingsRow'
import { useSettingsMember } from '@/components/settings/useSettingsMember'
import { useMemberProfile } from '@/lib/firebase/useMemberProfile'
import { useLang } from '@/lib/i18n/useLang'

// Notifications, its own page under /settings (app: landly-mobile/src/app/settings/notifications.tsx): browser
// notifications, then marketing emails. The two choices are independent.
export default function NotificationsPage() {
  const { t } = useLang()
  const user = useSettingsMember()
  const { profile } = useMemberProfile(user)

  return (
    <SettingsPageShell title={t('notif_title')}>
      {user ? (
        <SettingsGroup id="settings-notifications">
          <PushToggle key={`push-${user.uid}`} user={user} optIn={profile ? profile.notificationsOptIn : null} />
          <MarketingToggle key={`marketing-${user.uid}`} user={user} optIn={profile ? profile.marketingOptIn : null} />
        </SettingsGroup>
      ) : (
        <div className="h-40" aria-hidden="true" />
      )}
    </SettingsPageShell>
  )
}
