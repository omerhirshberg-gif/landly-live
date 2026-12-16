'use client'

import { Bell } from 'lucide-react'
import PushInstallSteps from '@/components/push/PushInstallSteps'
import { NOTIFICATION_POINTS } from '@/lib/brand/onboardingIcons'
import type { PushRowState } from '@/lib/push/pushPreference'
import { useLang } from '@/lib/i18n/useLang'
import Button from '../entrance/Button'
import Notice from '../entrance/Notice'
import PointList from './PointList'

// "Enable" asks the browser for permission and registers this browser for push; "Maybe Later" asks nothing. Every
// state has a way on to the celebration: blocked, and Safari on iPhone before the site is on the Home Screen, continue
// without push.
export default function NotificationsStep({
  state,
  busy,
  failed,
  onEnable,
  onLater,
}: {
  state: PushRowState
  busy: 'enable' | 'later' | null
  failed: boolean
  onEnable: () => void
  onLater: () => void
}) {
  const { t } = useLang()
  return (
    <>
      <PointList points={NOTIFICATION_POINTS.map((p) => ({ icon: p.icon, label: t(p.key) }))} className="mb-6" />
      {failed && state !== 'blocked' && <Notice>{t('notif_push_error')}</Notice>}
      {state === 'install' && <PushInstallSteps className="mb-6 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4" />}
      {state === 'blocked' && <p className="mb-4 text-center text-sm leading-5 text-slate-600">{t('notif_push_blocked')}</p>}
      {state === 'on' && <p className="mb-4 text-center text-sm leading-5 text-slate-600">{t('onb_notif_on')}</p>}
      <div className="grid gap-2.5">
        {state === 'off' ? (
          <>
            <Button icon={<Bell className="h-5 w-5" strokeWidth={2} />} label={t(failed ? 'onb_notif_retry' : 'onb_notif_enable')} onClick={onEnable} busy={busy === 'enable'} disabled={busy === 'later'} large />
            <Button label={t('onb_notif_later')} onClick={onLater} busy={busy === 'later'} disabled={busy === 'enable'} variant="secondary" />
          </>
        ) : (
          <Button label={t('onb_continue')} onClick={state === 'on' ? onEnable : onLater} busy={busy !== null} large />
        )}
      </div>
    </>
  )
}
