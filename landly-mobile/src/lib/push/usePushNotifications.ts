import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { type Href, router } from 'expo-router'
import type { User } from 'firebase/auth'
import { appPathForLink } from '@shared/navigation/deepLinks'
import { isPushPath } from '@shared/push/messages'
import { useLang } from '../../i18n/LangProvider'
import { notificationsModule } from './notificationPermission'
import { refreshPush } from './pushDevice'
import { warmPushSnapshot } from './pushSnapshot'

/** The app route a notification's path opens, or null for anything that isn't one of the member's voucher pages. */
export function appRouteForPush(path: unknown): string | null {
  if (!isPushPath(path)) return null
  return path === '/member' ? '/wallet' : appPathForLink(path)
}

/**
 * Notifications for the signed-in app (the root navigator mounts it once): keeps this phone's token fresh, and opens
 * the voucher a tapped notification is about. A tap is held until the navigator is up, the member is signed in and the
 * app lock is open, so nothing is opened past Face ID; signing out drops it.
 */
export function usePushNotifications({ user, signedIn, stackUp, locked }: { user: User | null; signedIn: boolean; stackUp: boolean; locked: boolean }) {
  const { lang, t } = useLang()
  const [pending, setPending] = useState<string | null>(null)
  const handled = useRef<string | null>(null)

  useEffect(() => {
    const N = notificationsModule()
    if (!N) return
    N.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    })
    const take = (response: import('expo-notifications').NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER) return
      // The launch response is also delivered to the listener on some launches: one tap, one navigation.
      const id = response.notification.request.identifier
      if (handled.current === id) return
      handled.current = id
      const route = appRouteForPush(response.notification.request.content.data?.path)
      if (route) setPending(route)
    }
    try {
      take(N.getLastNotificationResponse())
      N.clearLastNotificationResponse()
    } catch {
      // Nothing launched the app.
    }
    const sub = N.addNotificationResponseReceivedListener(take)
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (!pending || !signedIn || !stackUp || locked) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consumed once, after the navigator and the lock allow it
    setPending(null)
    router.push(pending as Href)
  }, [pending, signedIn, stackUp, locked])

  const wasSignedIn = useRef(signedIn)
  useEffect(() => {
    // A tap never outlives the session it arrived in.
    if (wasSignedIn.current && !signedIn) setPending(null)
    wasSignedIn.current = signedIn
  }, [signedIn])

  const member = signedIn ? user : null
  const uid = member?.uid ?? null
  useEffect(() => {
    // So Settings > Notifications knows the shape of its push row before it is opened.
    if (!uid) return
    warmPushSnapshot(uid)
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') warmPushSnapshot(uid)
    })
    return () => sub.remove()
  }, [uid])

  useEffect(() => {
    const N = notificationsModule()
    if (!N || !member) return
    const refresh = () => void refreshPush(member, lang, t)
    refresh()
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh()
    })
    const rotated = N.addPushTokenListener(refresh)
    return () => {
      state.remove()
      rotated.remove()
    }
  }, [member, lang, t])
}
