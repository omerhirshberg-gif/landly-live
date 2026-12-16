import type { Lang } from '@/lib/i18n/translations'
import type { PushPlatform } from '../pushTokens'

export interface OutgoingPush {
  /** sha256 of the token: the document id, and how results are matched back. */
  hash: string
  token: string
  platform: PushPlatform
  lang: Lang
  title: string
  body: string
  /** A same-site path the tap opens. */
  path: string
}

export interface SendResult {
  hash: string
  outcome: 'sent' | 'dead' | 'failed'
  /** Expo's ticket id, whose receipt says later whether APNs took the message. */
  ticket?: string
}
