import 'server-only'
import type { Message } from 'firebase-admin/messaging'
import { getAdminMessaging } from '@/lib/firebase/admin'
import { RTL_LANGS } from '@/lib/i18n/translations'
import { PUSH_CHANNEL_ID } from '../pushTokens'
import type { OutgoingPush, SendResult } from './types'

// Android and web delivery, with the Admin SDK of this deployment's own Firebase project (envGuard.ts). Both are
// data-only messages: expo-notifications presents an Android one from `title` / `message` and hands `body` (JSON) to
// the app as the notification's data, and the website's service worker draws its own.
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'])

export function fcmMessage(push: OutgoingPush): Message {
  if (push.platform === 'android') {
    return {
      token: push.token,
      android: { priority: 'high' },
      data: { title: push.title, message: push.body, body: JSON.stringify({ path: push.path }), channelId: PUSH_CHANNEL_ID },
    }
  }
  return {
    token: push.token,
    webpush: { headers: { Urgency: 'high', TTL: '86400' } },
    data: { title: push.title, body: push.body, path: push.path, lang: push.lang, dir: (RTL_LANGS as readonly string[]).includes(push.lang) ? 'rtl' : 'ltr' },
  }
}

export async function sendFcmPushes(messages: OutgoingPush[]): Promise<SendResult[]> {
  if (messages.length === 0) return []
  try {
    const { responses } = await getAdminMessaging().sendEach(messages.map(fcmMessage))
    return messages.map((message, n) => {
      const response = responses[n]
      if (response?.success) return { hash: message.hash, outcome: 'sent' as const }
      const code = response?.error?.code ?? 'unknown'
      if (!DEAD.has(code)) console.error('FCM push send failed', code)
      return { hash: message.hash, outcome: DEAD.has(code) ? ('dead' as const) : ('failed' as const) }
    })
  } catch (error) {
    console.error('FCM push send failed', error instanceof Error ? error.message : 'unknown error')
    return messages.map((message) => ({ hash: message.hash, outcome: 'failed' as const }))
  }
}
