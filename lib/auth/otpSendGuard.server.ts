import 'server-only'
import { createHash } from 'node:crypto'
import { Timestamp, type Firestore } from 'firebase-admin/firestore'
import type { CountryCode } from 'libphonenumber-js'
import { RATE_LIMIT_COLLECTION } from './durableRateLimit.server'
import { OTP_RESEND_COOLDOWN_MS } from './phoneVerification'

// What stands between a signed-in caller and a paid SMS or WhatsApp message.
// reserveOtpSend() is called before the provider: one transaction checks the
// member's one-minute cooldown and the three daily caps and, if all pass,
// writes the cooldown and counts the send. Parallel requests conflict on the
// same documents, so only one can reserve. A send the provider then refuses
// stays counted: a timed-out request may still have been delivered and billed.
//
// Fails closed: if the transaction throws, the caller must not send.
//
// The counters live in rateLimits/* (server-only in firestore.rules, TTL on
// expiresAt), keyed by a hash, so no uid or phone number is stored in an id.

export const OTP_DAILY_CAPS = { user: 3, destination: 5, global: 300 } as const

// Countries a code may be sent to: Israel and where members come from. SMS and
// WhatsApp pumping targets premium routes in countries we have no members in.
// OTP_COUNTRY_ALLOWLIST (comma-separated ISO codes) replaces the list without a deploy of code.
const DEFAULT_COUNTRIES = (
  'IL US CA GB GG JE IM IE FR BE CH LU MC DE AT NL IT PT ES SE NO DK FI IS PL CZ SK HU RO BG GR CY MT HR SI RS EE LV LT ' +
  'RU UA BY MD GE AM AZ KZ UZ TR AU NZ ZA MX AR BR CL CO PE UY VE EC BO PY CR PA GT DO PR IN JP KR SG TH PH AE MA'
).split(' ')

export function isOtpCountryAllowed(country: CountryCode | undefined): boolean {
  if (!country) return false
  const configured = (process.env.OTP_COUNTRY_ALLOWLIST ?? '').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean)
  return (configured.length ? configured : DEFAULT_COUNTRIES).includes(country)
}

export type OtpReservation =
  | { ok: true }
  | { ok: false; reason: 'cooldown'; retryAfter: number }
  | { ok: false; reason: 'user' | 'destination' | 'global' }

const hashed = (scope: string, key: string) => `${scope}_${createHash('sha256').update(`landly-rate:${scope}:${key}`).digest('hex').slice(0, 32)}`
const DAY_MS = 24 * 60 * 60 * 1000

export async function reserveOtpSend(db: Firestore, { uid, phone }: { uid: string; phone: string }, now = Date.now()): Promise<OtpReservation> {
  // Calendar days in UTC: the day is part of each counter's id, so a new day starts at zero.
  const day = new Date(now).toISOString().slice(0, 10)
  const expiresAt = Timestamp.fromMillis(Math.floor(now / DAY_MS) * DAY_MS + DAY_MS)
  const col = db.collection(RATE_LIMIT_COLLECTION)
  const cooldownRef = col.doc(hashed('otp-cooldown', uid))
  const counters = [
    { reason: 'user', max: OTP_DAILY_CAPS.user, ref: col.doc(hashed('otp-user', `${day}:${uid}`)) },
    { reason: 'destination', max: OTP_DAILY_CAPS.destination, ref: col.doc(hashed('otp-destination', `${day}:${phone}`)) },
    { reason: 'global', max: OTP_DAILY_CAPS.global, ref: col.doc(`otp-global_${day}`) },
  ] as const

  return db.runTransaction(async (tx): Promise<OtpReservation> => {
    const [cooldown, ...snaps] = await Promise.all([tx.get(cooldownRef), ...counters.map((c) => tx.get(c.ref))])
    const lastSentAt = cooldown.get('lastSentAt')
    const wait = lastSentAt instanceof Timestamp ? lastSentAt.toMillis() + OTP_RESEND_COOLDOWN_MS - now : 0
    if (wait > 0) return { ok: false, reason: 'cooldown', retryAfter: Math.ceil(wait / 1000) }

    const counts = snaps.map((snap) => (typeof snap.get('count') === 'number' ? (snap.get('count') as number) : 0))
    for (const [i, counter] of counters.entries()) {
      if (counts[i] >= counter.max) return { ok: false, reason: counter.reason }
    }
    tx.set(cooldownRef, { lastSentAt: Timestamp.fromMillis(now), expiresAt: Timestamp.fromMillis(now + OTP_RESEND_COOLDOWN_MS) })
    counters.forEach((counter, i) => tx.set(counter.ref, { count: counts[i] + 1, expiresAt }))
    return { ok: true }
  })
}
