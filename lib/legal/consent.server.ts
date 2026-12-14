import 'server-only'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { TERMS_VERSION } from './termsVersion'

// The acceptance record a member cannot edit: consents/{uid}, written only here (firestore.rules denies clients).
// users/{uid} carries the same three fields, which the rules freeze once the profile exists.

/** How old a profile may be and still be stamped with the current version: older accounts accepted an earlier text. */
const NEW_ACCOUNT_MS = 7 * 24 * 60 * 60 * 1000

/** 'profile_record': copied from the profile where the sign-in method isn't known. */
export type ConsentSource = 'signup_checkbox' | 'provider_disclosure' | 'profile_record' | 'onboarding_reader'

/**
 * Records an acceptance given just now (the email sign-up checkbox). Keeps the first record if there is one.
 * `scrolled`: the client reports the member reached the end of both texts in the sign-up reader. The time is the
 * server's; that scrolling happened is the client's word.
 */
export async function recordConsent(db: Firestore, uid: string, source: ConsentSource, scrolled = false): Promise<void> {
  const ref = db.collection('consents').doc(uid)
  const reviewed = scrolled ? { termsScrolledAt: FieldValue.serverTimestamp() } : {}
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(ref)
    if (!existing.exists) tx.create(ref, { agreedToTerms: true, isAgeConfirmed: true, termsVersion: TERMS_VERSION, source, termsAgreedAt: FieldValue.serverTimestamp(), ...reviewed })
    else if (scrolled && !existing.get('termsScrolledAt')) tx.update(ref, reviewed)
  })
}

/**
 * For a new account whose profile the client wrote (Google, Apple) or whose server write failed: copies an existing
 * record onto the profile, or records the acceptance the profile holds. `scrolled` is the member accepting in the legal
 * reader: it records consent for a stub profile that has none. Without it, an account with no record gets nothing:
 * consent is never invented. It never stamps over an earlier termsScrolledAt.
 */
export async function syncNewAccountConsent(db: Firestore, uid: string, signInProvider: string | null, now = Date.now(), scrolled = false): Promise<boolean> {
  const userRef = db.collection('users').doc(uid)
  const consentRef = db.collection('consents').doc(uid)
  return db.runTransaction(async (tx) => {
    const [user, consent] = [await tx.get(userRef), await tx.get(consentRef)]
    const data = user.data()
    if (!data) return false
    const created = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : 0
    const isNew = now - created <= NEW_ACCOUNT_MS
    const scrolledAt = consent.get('termsScrolledAt') ?? (scrolled && isNew ? FieldValue.serverTimestamp() : null)
    const reviewed = scrolledAt ? { termsScrolledAt: scrolledAt } : {}
    if (consent.exists) {
      if (scrolledAt && !consent.get('termsScrolledAt')) tx.update(consentRef, reviewed)
      const stamp = data.termsScrolledAt ? {} : reviewed
      if (!data.termsVersion) {
        tx.update(userRef, {
          agreedToTerms: true,
          isAgeConfirmed: true,
          termsVersion: consent.get('termsVersion'),
          termsAgreedAt: data.termsAgreedAt ?? consent.get('termsAgreedAt'),
          ...stamp,
        })
      } else if (Object.keys(stamp).length) tx.update(userRef, stamp)
      return true
    }
    if (data.agreedToTerms !== true) {
      if (!scrolled) return false
      // Accepted just now in the reader, so every time is the server's, whatever the account's age.
      const now = FieldValue.serverTimestamp()
      const accepted = { agreedToTerms: true, isAgeConfirmed: true, termsVersion: TERMS_VERSION, termsAgreedAt: now, termsScrolledAt: now }
      tx.create(consentRef, { ...accepted, source: 'onboarding_reader' })
      tx.update(userRef, accepted)
      return true
    }
    if (!isNew) return false
    const termsAgreedAt = data.termsAgreedAt ?? FieldValue.serverTimestamp()
    const source: ConsentSource = signInProvider === null ? 'profile_record' : signInProvider === 'password' ? 'signup_checkbox' : 'provider_disclosure'
    tx.create(consentRef, { agreedToTerms: true, isAgeConfirmed: true, termsVersion: TERMS_VERSION, source, termsAgreedAt, ...reviewed })
    tx.update(userRef, { termsVersion: TERMS_VERSION, ...reviewed })
    return true
  })
}

/**
 * A new account closed the legal reader: removes its stub profile. Only a profile that never accepted anything and
 * never did anything is removed; anything else is left alone. Returns whether it was removed.
 */
export async function discardUnconsentedProfile(db: Firestore, uid: string): Promise<boolean> {
  const userRef = db.collection('users').doc(uid)
  const owned = (collection: string) => db.collection(collection).where('userId', '==', uid).limit(1)
  const removed = await db.runTransaction(async (tx) => {
    const user = await tx.get(userRef)
    const data = user.data()
    if (!data || data.agreedToTerms === true || data.onboardingCompletedAt) return false
    const [consent, business, orders, vouchers] = [
      await tx.get(db.collection('consents').doc(uid)), await tx.get(db.collection('businesses').doc(uid)),
      await tx.get(owned('orders')), await tx.get(owned('vouchers')),
    ]
    if (consent.exists || business.exists || !orders.empty || !vouchers.empty) return false
    tx.delete(userRef)
    return true
  })
  // Sessions and push tokens written while the stub existed.
  if (removed) await db.recursiveDelete(userRef)
  return removed
}
