'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/lib/firebase/useAuth'
import { useInAdminPortal } from '@/lib/admin/adminPortalFlag'
import { beatWebSession } from '@/lib/account/webSession'
import { refreshWebPush } from '@/lib/push/webPush'
import { warmWebPushSnapshot } from '@/lib/push/webPushSnapshot'
import { useLang } from '@/lib/i18n/useLang'

// Keeps this browser's row in Privacy & Security › Sessions fresh while a
// verified member is signed in: on load and whenever the tab comes back into
// view (throttled in lib/account/webSession.ts). Business and admin logins
// aren't members, so their portals never write one. Renders nothing.
export default function SessionHeartbeat() {
  const { user } = useAuth()
  const { lang } = useLang()
  const pathname = usePathname() ?? ''
  // The admin portal's real URL is a secret prefix; its shell raises a flag instead (lib/admin/adminPortalFlag.ts).
  const inAdmin = useInAdminPortal()
  const portal = pathname.startsWith('/business') || pathname.startsWith('/admin') || inAdmin
  const uid = user && user.emailVerified && !portal ? user.uid : null

  useEffect(() => {
    if (!uid) return
    void beatWebSession(uid)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void beatWebSession(uid)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [uid])

  // A browser with push on keeps its token (and the language it is written in) fresh the same way.
  const member = uid ? user : null
  useEffect(() => {
    if (!member) return
    // Also learns whether push is offered, so /settings/notifications knows the shape of its row before it is opened.
    void warmWebPushSnapshot()
    void refreshWebPush(member, lang)
  }, [member, lang])

  return null
}
