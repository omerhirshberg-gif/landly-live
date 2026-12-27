import 'server-only'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { applyUnsubscribe } from './applyUnsubscribe.server'
import { emailHash, SUPPRESSIONS_COLLECTION, USERS_COLLECTION } from './audience.server'
import { normalizeEmail } from './unsubscribeToken'

/** Where a member gave their marketing opt-in: the Settings switch, or the optional card in setup. */
export type MarketingOptInSource = 'settings' | 'onboarding'

/** The request's `source`, whitelisted: anything but 'onboarding' is the Settings switch. */
export function marketingOptInSource(value: unknown): MarketingOptInSource {
  return value === 'onboarding' ? 'onboarding' : 'settings'
}

/**
 * A member's own marketing choice, with the server's time and where it was given (`source`) as its record. Opting out reaches every list that holds the
 * address, as the unsubscribe link does. Opting in is a fresh consent: it lifts the member's earlier unsubscribe,
 * never a suppression the team set. False when there is no profile.
 */
export async function setMarketingPreference(
  db: Firestore,
  uid: string,
  email: string,
  optIn: boolean,
  now: FieldValue,
  source: MarketingOptInSource = 'settings'
): Promise<boolean> {
  const userRef = db.collection(USERS_COLLECTION).doc(uid)
  if (!(await userRef.get()).exists) return false
  if (!optIn) {
    await userRef.update({ marketingOptIn: false, unsubscribedAt: now })
    if (email) await applyUnsubscribe(email)
    return true
  }
  await userRef.update({ marketingOptIn: true, marketingOptInAt: now, marketingOptInSource: source, unsubscribed: FieldValue.delete(), unsubscribedAt: FieldValue.delete() })
  if (email) {
    const suppression = db.collection(SUPPRESSIONS_COLLECTION).doc(emailHash(normalizeEmail(email)))
    const snap = await suppression.get()
    if (snap.exists && snap.get('reason') !== 'admin') await suppression.delete()
  }
  return true
}
