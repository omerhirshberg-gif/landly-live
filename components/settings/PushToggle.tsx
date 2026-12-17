'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import type { User } from 'firebase/auth'
import IconFrame from '@/components/ui/IconFrame'
import PushInstallSteps from '@/components/push/PushInstallSteps'
import { requestNotificationPermission } from '@/components/auth/onboarding/notificationPermission'
import { pushControlState } from '@/lib/push/pushPreference'
import { usePushRowVisit } from '@/lib/push/usePushRowVisit'
import { disableWebPush, enableWebPush } from '@/lib/push/webPush'
import { notifyWebPushChanged, useWebPushRowFacts, warmWebPushSnapshot } from '@/lib/push/webPushSnapshot'
import { useLang } from '@/lib/i18n/useLang'

// The push switch on /settings/notifications (app: landly-mobile/src/components/PushToggle.tsx), for this browser only.
// The row is drawn from the first frame and keeps its height for the visit (usePushRowVisit); it is absent only where
// push is known to be off or the browser can't do it. Nothing is asked until the member taps it.
export default function PushToggle({ user }: { user: User }) {
  const { t, lang } = useLang()
  const { facts, hydrated } = useWebPushRowFacts(user.uid)
  const { layout, collapsing, relayout } = usePushRowVisit(facts, hydrated)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [gone, setGone] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    void warmWebPushSnapshot()
    // Read again on return: the member may have changed it in the browser's settings meanwhile.
    const onVisible = () => {
      if (document.visibilityState === 'visible') relayout()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [relayout])

  useEffect(() => {
    if (!collapsing) return
    const timer = setTimeout(() => setGone(true), 220)
    return () => clearTimeout(timer)
  }, [collapsing])

  if (layout === 'none' || gone) return null

  // The one removal a visit allows: it opened before this browser had ever heard whether push is offered, and it isn't.
  const frame = (row: React.ReactNode) => (
    <div inert={collapsing} className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${collapsing ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'}`}>
      <div className="min-h-0 overflow-hidden">{row}</div>
    </div>
  )

  if (layout === 'install') {
    return frame(
      <div className="flex gap-3 px-4 py-3 text-ink">
        <IconFrame icon={Bell} size="sm" tone="ink" />
        <div className="min-w-0 flex-1">
          <p className="text-copy font-semibold">{t('notif_push_title')}</p>
          <PushInstallSteps className="mt-0.5" />
        </div>
      </div>,
    )
  }

  const state = pushControlState(facts, layout)
  const checking = state === 'checking'
  const on = state === 'on'
  const disabled = saving || checking || state === 'blocked'

  const toggle = async () => {
    if (inFlight.current || state === 'blocked') return
    inFlight.current = true
    setSaving(true)
    setFailed(false)
    try {
      if (on) {
        if (!(await disableWebPush(user))) setFailed(true)
      } else {
        const result = await enableWebPush(user, lang, requestNotificationPermission)
        notifyWebPushChanged()
        relayout()
        setFailed(result === 'error')
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return frame(
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-busy={checking}
        aria-describedby={layout === 'blocked' ? 'push-notice' : undefined}
        disabled={disabled}
        onClick={() => void toggle()}
        className={`tap-target flex w-full items-center gap-3 min-h-[56px] px-4 py-3 text-start text-ink transition-colors [@media(hover:hover)]:hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:bg-slate-50 ${checking ? '' : 'disabled:opacity-60'}`}
      >
        <IconFrame icon={Bell} size="sm" tone="ink" />
        <span className="min-w-0 flex-1">
          <span className="block text-copy font-semibold">{t('notif_push_title')}</span>
          <span className="block text-meta text-slate-500">{t('notif_push_sub')}</span>
        </span>
        {/* While checking, a plain track the size of the switch; only the switch fades in when the answer lands. */}
        <span aria-hidden="true" className={`flex h-7 w-12 flex-shrink-0 rounded-full p-0.5 transition-colors duration-150 motion-reduce:transition-none ${checking ? 'justify-start bg-slate-100' : on ? 'justify-end bg-brand' : 'justify-start bg-slate-300'}`}>
          <span className={`h-6 w-6 rounded-full bg-white shadow-sm transition-opacity duration-150 motion-reduce:transition-none ${checking ? 'opacity-0' : 'opacity-100'}`} />
        </span>
      </button>
      {layout === 'blocked' && <p id="push-notice" className="px-4 pb-3 text-meta text-slate-600">{t('notif_push_blocked')}</p>}
      {failed && <p role="alert" className="px-4 pb-3 text-meta font-semibold text-red-700">{t('notif_push_error')}</p>}
    </div>
  )
}
