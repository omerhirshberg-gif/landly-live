import 'server-only'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import { parseUserStatus } from '@/lib/admin/userStatus'
import { isValidLang } from '@/lib/auth/requestContext'
import { isPushPath, pushCopy, type PushEvent } from './messages'
import { isPushEnabled } from './pushFlag.server'
import { PROVIDER_FOR_PLATFORM, PUSH_DELIVERIES, PUSH_TOKEN_OWNERS, type PushPlatform } from './pushTokens'
import { removeDeadToken } from './pushTokens.server'
import { fetchExpoReceipts, sendExpoPushes } from './providers/expo.server'
import { sendFcmPushes } from './providers/fcm.server'
import type { OutgoingPush, SendResult } from './providers/types'

const DAY_MS = 86_400_000
/** How long a delivery record (and with it the "already sent" answer for its key) is kept. TTL on expiresAt. */
const KEEP_MS = 60 * DAY_MS

export type PushSkip = 'disabled' | 'bad_path' | 'inactive' | 'no_devices' | 'duplicate' | 'error'
export type PushOutcome = { sent: number; failed: number; removed: number; skipped?: PushSkip }

const skip = (skipped: PushSkip): PushOutcome => ({ sent: 0, failed: 0, removed: 0, skipped })

/**
 * Sends one event to every device the member has push on. `key` names the event once ("order_<id>"): a second call
 * with the same key sends nothing, unless the first reached no device at all. Never throws, because every caller has
 * something more important to finish (a settled payment, a cron run).
 */
export async function sendPushToUser(
  db: Firestore,
  uid: string,
  push: { key: string; event: PushEvent; path: string },
): Promise<PushOutcome> {
  if (!isPushEnabled()) return skip('disabled')
  if (!isPushPath(push.path)) return skip('bad_path')
  try {
    const userRef = db.collection('users').doc(uid)
    const [user, tokens] = await Promise.all([userRef.get(), userRef.collection('pushTokens').get()])
    if (!user.exists || parseUserStatus(user.get('status')) !== 'active') return skip('inactive')
    if (tokens.docs.length === 0) return skip('no_devices')

    const owners = await db.getAll(...tokens.docs.map((doc) => db.collection(PUSH_TOKEN_OWNERS).doc(doc.id)))
    const cutoff = user.get('sessionsValidAfter')
    const messages: OutgoingPush[] = []
    tokens.docs.forEach((doc, n) => {
      if (owners[n]?.get('uid') !== uid) return
      // Registered before the member's sessions were revoked (sign out everywhere, password reset): that device is signed out.
      const updatedAt = doc.get('updatedAt')
      if (cutoff instanceof Timestamp && !(updatedAt instanceof Timestamp && updatedAt.toMillis() >= cutoff.toMillis())) return
      const platform = doc.get('platform') as PushPlatform
      const token = doc.get('token')
      if (typeof token !== 'string' || !(platform in PROVIDER_FOR_PLATFORM)) return
      const stored = doc.get('lang')
      const lang = isValidLang(stored) ? stored : 'en'
      messages.push({ hash: doc.id, token, platform, lang, path: push.path, ...pushCopy(push.event, lang) })
    })
    if (messages.length === 0) return skip('no_devices')

    // Claimed before sending, so a concurrent retry of the same event finds it taken.
    const delivery = db.collection(PUSH_DELIVERIES).doc(push.key)
    try {
      await delivery.create({ uid, event: push.event, receiptsPending: false, expiresAt: Timestamp.fromMillis(Date.now() + KEEP_MS) })
    } catch (error) {
      if ((error as { code?: unknown }).code === 6) return skip('duplicate')
      throw error
    }

    const expo = messages.filter((m) => PROVIDER_FOR_PLATFORM[m.platform] === 'expo')
    const fcm = messages.filter((m) => PROVIDER_FOR_PLATFORM[m.platform] === 'fcm')
    const results: SendResult[] = (await Promise.all([expo.length ? sendExpoPushes(expo) : [], sendFcmPushes(fcm)])).flat()

    const dead = results.filter((r) => r.outcome === 'dead')
    await Promise.all(dead.map((r) => removeDeadToken(db, uid, r.hash)))
    const sent = results.filter((r) => r.outcome === 'sent')
    const failed = results.length - sent.length - dead.length
    if (sent.length === 0 && failed > 0) {
      // Nobody got it: release the key so the caller's next run can try again.
      await delivery.delete()
    } else {
      const tickets = sent.flatMap((r) => (r.ticket ? [{ id: r.ticket, hash: r.hash }] : []))
      if (tickets.length) await delivery.update({ tickets, receiptsPending: true, sentAt: Timestamp.now() })
    }
    return { sent: sent.length, failed, removed: dead.length }
  } catch (error) {
    console.error('Push dispatch failed', { event: push.event, reason: error instanceof Error ? error.message : 'unknown error' })
    return skip('error')
  }
}

/** Expo says a message was accepted at send time and only later whether APNs took it. Run by /api/cron/push-receipts. */
export async function checkPushReceipts(db: Firestore, now: Timestamp = Timestamp.now(), limit = 300): Promise<{ checked: number; removed: number }> {
  const snap = await db.collection(PUSH_DELIVERIES).where('receiptsPending', '==', true).limit(limit).get()
  const due = snap.docs.filter((doc) => {
    const sentAt = doc.get('sentAt')
    return sentAt instanceof Timestamp && now.toMillis() - sentAt.toMillis() >= 15 * 60_000
  })
  if (due.length === 0) return { checked: 0, removed: 0 }
  const tickets = due.flatMap((doc) => (doc.get('tickets') ?? []) as { id: string; hash: string }[])
  const receipts = await fetchExpoReceipts(tickets.map((t) => t.id))
  let removed = 0
  for (const doc of due) {
    const own = (doc.get('tickets') ?? []) as { id: string; hash: string }[]
    for (const ticket of own) {
      if (receipts.get(ticket.id) !== 'dead') continue
      await removeDeadToken(db, doc.get('uid'), ticket.hash)
      removed++
    }
    const waiting = own.filter((t) => !receipts.has(t.id))
    // Expo keeps receipts for a day; after that there is nothing left to ask.
    const expired = now.toMillis() - (doc.get('sentAt') as Timestamp).toMillis() > DAY_MS
    await doc.ref.update(waiting.length && !expired ? { tickets: waiting } : { tickets: [], receiptsPending: false })
  }
  return { checked: tickets.length, removed }
}
