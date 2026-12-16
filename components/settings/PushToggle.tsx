'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import type { User } from 'firebase/auth'
import IconFrame from '@/components/ui/IconFrame'
import PushInstallSteps from '@/components/push/PushInstallSteps'
import { requestNotificationPermission } from '@/components/auth/onboarding/notificationPermission'
import { fetchPushEnabled } from '@/lib/push/pushClient'
import { pushRowState, type PushPermission, type PushSupport } from '@/lib/push/pushPreference'
import { browserPushPermission, browserPushSupport, disableWebPush, enableWebPush, isWebPushRegistered } from '@/lib/push/webPush'
import { useLang } from '@/lib/i18n/useLang'

// The push switch on /settings/notifications (app: landly-mobile/src/components/PushToggle.tsx), for this browser only.
// Hidden while the deployment has push off and in browsers that can't do it. Nothing is asked until the member taps it.
export default function PushToggle({ user }: { user: User }) {
  const { t, lang } = useLang()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [device, setDevice] = useState<{ support: PushSupport; permission: PushPermission }>({ support: 'unsupported', permission: 'unsupported' })
  const [registered, setRegistered] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    let live = true
    const read = () => {
      if (document.visibilityState !== 'visible') return
      setDevice({ support: browserPushSupport(), permission: browserPushPermission() })
      setRegistered(isWebPushRegistered(user.uid))
    }
    read()
    void fetchPushEnabled().then((value) => live && setEnabled(value))
    // Read again on return: the member may have changed it in the browser's settings meanwhile.
    document.addEventListener('visibilitychange', read)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', read)
    }
  }, [user.uid])

  const state = pushRowState({ enabled, ...device, registered })
  if (state === 'hidden') return null

  if (state === 'install') {
    return (
      <div className="flex gap-3 px-4 py-3 text-ink">
        <IconFrame icon={Bell} size="sm" tone="ink" />
        <div className="min-w-0 flex-1">
          <p className="text-copy font-semibold">{t('notif_push_title')}</p>
          <PushInstallSteps className="mt-0.5" />
        </div>
      </div>
    )
  }

  const on = state === 'on'
  const disabled = saving || state === 'blocked'

  const toggle = async () => {
    if (inFlight.current || state === 'blocked') return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      if (on) {
        if (await disableWebPush(user)) setRegistered(false)
        else setFailed(true)
      } else {
        const result = await enableWebPush(user, lang, requestNotificationPermission)
        setDevice((current) => ({ ...current, permission: browserPushPermission() }))
        setRegistered(result === 'on')
        setFailed(result === 'error')
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={state === 'blocked' ? 'push-notice' : undefined}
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
      {state === 'blocked' && <p id="push-notice" className="px-4 pb-3 text-meta text-slate-600">{t('notif_push_blocked')}</p>}
      {failed && <p role="alert" className="px-4 pb-3 text-meta font-semibold text-red-700">{t('notif_push_error')}</p>}
    </div>
  )
}
