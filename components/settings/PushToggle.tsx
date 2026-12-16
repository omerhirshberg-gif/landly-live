'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import type { User } from 'firebase/auth'
import IconFrame from '@/components/ui/IconFrame'
import { readNotificationPermission, requestNotificationPermission } from '@/components/auth/onboarding/notificationPermission'
import { invalidateMemberProfile } from '@/lib/firebase/useMemberProfile'
import { updateUserNotificationsOptIn } from '@/lib/firebase/users'
import { pushSwitchState, type PushPermission } from '@/lib/push/pushPreference'
import { useLang } from '@/lib/i18n/useLang'

// The browser notifications switch on /settings/notifications (website only for now; the app has no push in v1).
// Nothing is asked or saved until the member taps it.
export default function PushToggle({ user, optIn }: { user: User; optIn: boolean | null }) {
  const { t } = useLang()
  // null until mounted: the server render has no browser to ask.
  const [permission, setPermission] = useState<PushPermission | null>(null)
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)

  // Read again on return: the member may have changed it in the browser's settings meanwhile.
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === 'visible') setPermission(readNotificationPermission())
    }
    setPermission(readNotificationPermission())
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [])

  const state = permission === null ? null : pushSwitchState(chosen ?? optIn ?? false, permission)
  const on = state?.on ?? false
  const disabled = saving || optIn === null || !state || state.tap === 'none'

  const toggle = async () => {
    if (inFlight.current || !state || state.tap === 'none') return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      if (state.tap === 'request') {
        // First await in the handler: Safari and Firefox only show the prompt during the tap itself.
        const granted = await requestNotificationPermission()
        setPermission(readNotificationPermission())
        if (!granted) return
      }
      const next = state.tap !== 'disable'
      const before = chosen
      setChosen(next)
      try {
        await updateUserNotificationsOptIn(user.uid, next)
        invalidateMemberProfile(user.uid)
      } catch {
        setChosen(before)
        setFailed(true)
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const notice = state?.notice === 'blocked' ? t('notif_push_blocked') : state?.notice === 'unsupported' ? t('notif_push_unsupported') : null

  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={notice ? 'push-notice' : undefined}
        disabled={disabled}
        onClick={() => void toggle()}
        className="tap-target flex w-full items-center gap-3 min-h-[56px] px-4 py-3 text-start text-ink transition-colors [@media(hover:hover)]:hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:bg-slate-50 disabled:opacity-60"
      >
        <IconFrame icon={Bell} size="sm" tone="ink" />
        <span className="min-w-0 flex-1">
          <span className="block text-copy font-semibold">{t('notif_push_title')}</span>
          <span className="block text-meta text-slate-500">{t('notif_push_sub')}</span>
        </span>
        <span aria-hidden="true" className={`flex h-7 w-12 flex-shrink-0 rounded-full p-0.5 transition-colors motion-reduce:transition-none ${on ? 'justify-end bg-brand' : 'justify-start bg-slate-300'}`}>
          <span className="h-6 w-6 rounded-full bg-white shadow-sm" />
        </span>
      </button>
      {notice && <p id="push-notice" className="px-4 pb-3 text-meta text-slate-600">{notice}</p>}
      {failed && <p role="alert" className="px-4 pb-3 text-meta font-semibold text-red-700">{t('notif_push_error')}</p>}
    </div>
  )
}
