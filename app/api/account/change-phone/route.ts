import { NextResponse } from 'next/server'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { parsePhoneNumberFromString } from 'libphonenumber-js'
import { getAdminAuth, getAdminDb } from '@/lib/firebase/admin'
import { isOtpCountryAllowed, reserveOtpSend, type OtpReservation } from '@/lib/auth/otpSendGuard.server'
import { CLEAR_PENDING_PHONE, customerOrReply, heldByOther, logContactFailure, phoneHoldersQuery, preflight, replyFor } from '@/lib/account/contactChangeServer'
import { OTP_RESEND_SECONDS } from '@/lib/auth/otp'
import { resolveOtpChannel } from '@/lib/auth/otpChannel'
import {
  hashOtp,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  OtpDeliveryError,
  otpProvider,
  phoneVerificationMode,
} from '@/lib/auth/phoneVerification'
import { accountLang } from '@/lib/auth/requestContext'
import type { Lang } from '@/lib/i18n/translations'

// A new phone number from the profile screens' "Edit profile" ({ phone,
// lang }), and the "Resend code" in its verification dialog (the
// same number again), as E.164. A code costs money, so it takes a verified
// email, a country on the allowlist and a reservation against the daily caps
// (lib/auth/otpSendGuard.server.ts).
//
// { mode: 'direct' }: verification is off (lib/auth/phoneVerification.ts);
// the client saves the number itself, as before.
// { mode: 'otp', channel, resendIn }: the number now waits in
// users/{uid}.pendingPhone and a 6-digit code is on its way (SMS to a +972
// number, WhatsApp to any other); /api/account/verify-phone-otp applies it.
// A number already on another member's account is refused (phoneInUse):
// the WhatsApp support bot finds members by their number.
export function OPTIONS(request: Request) {
  return preflight(request)
}

export async function POST(request: Request) {
  const reply = replyFor(request)
  const decoded = await customerOrReply(request, reply)
  if (decoded instanceof NextResponse) return decoded
  const { uid } = decoded

  const body = await request.json().catch(() => null)
  const parsed = typeof body?.phone === 'string' && body.phone.startsWith('+') ? parsePhoneNumberFromString(body.phone) : undefined
  if (!parsed?.isValid()) return reply({ error: 'Invalid phone number.', reason: 'invalidPhone' }, 400)
  const phone = parsed.number

  if (phoneVerificationMode() === 'direct') return reply({ ok: true, mode: 'direct' })

  if (decoded.email_verified !== true) {
    // The claim can be stale right after verification; the live record decides.
    let verified = false
    try {
      verified = (await getAdminAuth().getUser(uid)).emailVerified === true
    } catch (err) {
      logContactFailure('change-phone', 'user', uid, err)
      return reply({ error: 'Service unavailable.', reason: 'unavailable' }, 503)
    }
    if (!verified) return reply({ error: 'Verify your email before continuing.', reason: 'unauthorized' }, 403)
  }
  if (!isOtpCountryAllowed(parsed.country)) return reply({ error: 'Codes cannot be sent to this country.', reason: 'countryNotSupported' }, 422)

  // The number decides (+972 is SMS, every other country WhatsApp); a client-sent channel is ignored.
  const channel = resolveOtpChannel(phone)
  let lang: Lang = accountLang(undefined, body?.lang)
  const db = getAdminDb()
  const userRef = db.collection('users').doc(uid)
  const verificationRef = db.collection('phoneVerifications').doc(uid)

  try {
    const [user, previous, holders] = await Promise.all([userRef.get(), verificationRef.get(), phoneHoldersQuery(db, phone).get()])
    lang = accountLang(user.get('preferredLanguage'), body?.lang)
    // The saved number may be sent a code while it is still unverified (the Profile card's "Verify now"); a verified one has nothing to change.
    if (user.get('phone') === phone && user.get('phoneVerified') === true) return reply({ error: 'Same phone number.', reason: 'samePhone' }, 400)
    if (heldByOther(holders, uid)) return reply({ error: 'Phone number in use.', reason: 'phoneInUse' }, 409)
    const lastSentAt = previous.get('lastSentAt')
    const wait = lastSentAt instanceof Timestamp ? lastSentAt.toMillis() + OTP_RESEND_COOLDOWN_MS - Date.now() : 0
    if (wait > 0) return reply({ error: 'Too many requests.', reason: 'rateLimited', retryAfter: Math.ceil(wait / 1000) }, 429)
  } catch (err) {
    logContactFailure('change-phone', 'read', uid, err)
    return reply({ error: 'Service unavailable.', reason: 'unavailable' }, 503)
  }

  // Last before the send: the cooldown and the caps are written here, so parallel requests can't both get through.
  let reservation: OtpReservation
  try {
    reservation = await reserveOtpSend(db, { uid, phone })
  } catch (err) {
    logContactFailure('change-phone', 'reserve', uid, err)
    return reply({ error: 'Service unavailable.', reason: 'unavailable' }, 503)
  }
  if (!reservation.ok) {
    if (reservation.reason === 'cooldown') return reply({ error: 'Too many requests.', reason: 'rateLimited', retryAfter: reservation.retryAfter }, 429)
    if (reservation.reason === 'global') console.error('[change-phone] global daily OTP cap reached')
    return reply({ error: 'Daily code limit reached.', reason: 'dailyLimit' }, 429)
  }

  // 019 generates the code, so it goes out first and what comes back is hashed
  // and stored. A send that fails leaves nothing pending, including a code sent
  // before (a failed resend closes the dialog).
  let code: string
  try {
    ;({ code } = await otpProvider().send({ phone, channel, lang }))
  } catch (err) {
    logContactFailure('change-phone', 'deliver', uid, err)
    const rollback = db.batch()
    rollback.delete(verificationRef)
    rollback.update(userRef, CLEAR_PENDING_PHONE)
    await rollback.commit().catch((e) => logContactFailure('change-phone', 'rollback', uid, e))
    return reply({ error: 'Could not send the code.', reason: 'delivery', channel: err instanceof OtpDeliveryError ? err.channel : channel }, 502)
  }

  try {
    const batch = db.batch()
    batch.set(verificationRef, {
      phone,
      channel,
      codeHash: hashOtp(uid, code),
      attempts: 0,
      expiresAt: Timestamp.fromMillis(Date.now() + OTP_TTL_MS),
      lastSentAt: Timestamp.now(),
    })
    batch.update(userRef, { pendingPhone: phone, pendingPhoneRequestedAt: FieldValue.serverTimestamp() })
    await batch.commit()
  } catch (err) {
    logContactFailure('change-phone', 'store', uid, err)
    return reply({ error: 'Could not save the change.', reason: 'failed' }, 503)
  }
  return reply({ ok: true, mode: 'otp', channel, resendIn: OTP_RESEND_SECONDS })
}
