import { updateProfile, type User } from 'firebase/auth'
import { arrayRemove, arrayUnion, doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc, type DocumentData } from 'firebase/firestore'
import { fullName, normalizePersonName, splitDisplayName } from '@/lib/auth/names'
import { canonicalCustomerType, personaNote, type CustomerType } from '@/lib/customerTypes'
import { db } from './config'
import { recheckSessionIfDenied } from './sessionCheck'

export interface UserDocument {
  email: string
  firstName: string
  lastName: string
  /** `${firstName} ${lastName}`, trimmed. */
  displayName: string
  /** E.164, or '' when the member skipped the WhatsApp card. */
  phone: string
  customerType: string
  /** Free text for customerType 'other' (optional). */
  customerTypeOther: string
  wishlistOfferIds: string[]
  preferredLanguage: string
  /** The member's account-wide push choice, from sign-up or /settings/notifications (no push tokens are stored yet). */
  notificationsOptIn: boolean
  /** The member ticked the marketing email checkbox on the sign-up form; false for everyone else. */
  marketingOptIn: boolean
  /** The onboarding cards were finished (users/{uid}.onboardingCompletedAt is set). */
  onboardingCompleted: boolean
  /** Download URL of the uploaded avatar (avatars/{uid}), or '' for none. */
  photoURL: string
  /** ISO alpha-2 code of the country the member moved from, or '' when not set (members from before the origin card). */
  countryOfOrigin: string
  /** Where in Israel the member lives (lib/profile/countryOfOrigin.ts ISRAEL_REGIONS), or '' when not set. */
  israelRegion: string
  /** A new email waiting for its confirmation link to be opened (server-written), or ''. */
  pendingEmail: string
  /** A new E.164 number waiting for its WhatsApp code (server-written), or ''. */
  pendingPhone: string
  /** True once `phone` came through the WhatsApp code (server-written); onboarding numbers stay false. */
  phoneVerified: boolean
  /** The legal reader was scrolled through at sign-up (users/{uid}.termsScrolledAt, server-written). */
  termsScrolled?: boolean
  /** An accepted-Terms record is on the profile (users/{uid}.agreedToTerms). */
  termsAccepted?: boolean
}

// A shape check only, so this module stays free of libphonenumber.
const isoCode = (v: unknown) => (typeof v === 'string' && /^[A-Z]{2}$/.test(v) ? v : '')

/**
 * Creates the users/{uid} doc if it's missing: on every Google or Apple
 * sign-in, and on an email+password account's first verified sign-in
 * (normally already created server-side by /api/auth/send-verification, names
 * included; sign-up itself writes nothing). The names come from `names` when
 * the provider sent them (Apple, first authorization only), else from the
 * Auth display name. An existing doc is left alone, except that a name Apple
 * sent fills in one that's still blank (an earlier attempt lost it).
 */
export async function ensureUserDocument(
  user: User,
  {
    preferredLanguage = 'en',
    names = null,
  }: { preferredLanguage?: string; names?: { firstName: string; lastName: string } | null } = {}
) {
  const ref = doc(db, 'users', user.uid)
  const snap = await getDoc(ref)
  if (snap.exists()) {
    if (names && !snap.data().firstName && !snap.data().lastName) {
      await updateDoc(ref, { firstName: names.firstName, lastName: names.lastName, displayName: `${names.firstName} ${names.lastName}`.trim() })
    }
    return
  }
  const { firstName, lastName } = names ?? splitDisplayName(user.displayName)
  await setDoc(ref, {
    email: user.email ?? '',
    firstName,
    lastName,
    displayName: `${firstName} ${lastName}`.trim(),
    phone: '',
    customerType: '',
    wishlistOfferIds: [],
    preferredLanguage,
    // Never opted in here: Google and Apple sign-ups don't see the sign-up form's
    // marketing checkbox, and an email account only lands here if the
    // server-side profile write failed, so its choice is lost, never invented.
    marketingOptIn: false,
    createdAt: serverTimestamp(),
    // No consent fields: the profile is only a stub until the member accepts the Terms and Privacy Policy in the legal
    // reader, and the server records that (lib/legal/consent.server.ts).
  })
}

export async function getUserDocument(uid: string): Promise<UserDocument | null> {
  const snap = await getDoc(doc(db, 'users', uid))
  return snap.exists() ? toUserDocument(snap.data()) : null
}

/**
 * Live users/{uid} for the profile screens (web /profile, the app's Profile
 * tab): a verified email or phone change applied on another device -- or by
 * the server -- clears its amber notice at once. Returns the unsubscribe.
 */
export function subscribeUserDocument(
  uid: string,
  onNext: (profile: UserDocument | null) => void,
  onError: (error: Error) => void
): () => void {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => onNext(snap.exists() ? toUserDocument(snap.data()) : null),
    (error) => {
      // A dead listener leaves the screens on their last values; say so while developing.
      if (process.env.NODE_ENV !== 'production') console.warn('[users] live users/{uid} listener failed:', error.code ?? error.message)
      recheckSessionIfDenied(error)
      onError(error)
    }
  )
}

function toUserDocument(data: DocumentData): UserDocument {
  return {
    email: data.email ?? '',
    firstName: typeof data.firstName === 'string' ? data.firstName : '',
    lastName: typeof data.lastName === 'string' ? data.lastName : '',
    displayName: data.displayName ?? '',
    phone: data.phone ?? '',
    customerType: canonicalCustomerType(typeof data.customerType === 'string' ? data.customerType : ''),
    customerTypeOther: typeof data.customerTypeOther === 'string' ? data.customerTypeOther : '',
    wishlistOfferIds: Array.isArray(data.wishlistOfferIds) ? data.wishlistOfferIds : [],
    preferredLanguage: data.preferredLanguage ?? 'en',
    notificationsOptIn: data.notificationsOptIn === true,
    marketingOptIn: data.marketingOptIn === true,
    onboardingCompleted: data.onboardingCompletedAt != null,
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
    countryOfOrigin: isoCode(data.countryOfOrigin),
    israelRegion: typeof data.israelRegion === 'string' ? data.israelRegion : '',
    pendingEmail: typeof data.pendingEmail === 'string' ? data.pendingEmail : '',
    pendingPhone: typeof data.pendingPhone === 'string' ? data.pendingPhone : '',
    phoneVerified: data.phoneVerified === true,
    termsScrolled: !!data.termsScrolledAt,
    termsAccepted: data.agreedToTerms === true,
  }
}

export async function updateUserDocument(
  uid: string,
  data: { displayName: string; phone: string; customerType?: string }
) {
  await updateDoc(doc(db, 'users', uid), data)
}

/**
 * A name typed in the profile editor (website /profile, the app's Profile
 * tab): users/{uid} first, then the Auth record, so the greeting, the avatar's
 * initials and every screen that falls back to Auth agree. The Auth update is
 * best effort: the doc is what the profile screens read.
 */
export async function updateUserName(user: User, names: { firstName: string; lastName: string }) {
  const firstName = normalizePersonName(names.firstName)
  const lastName = normalizePersonName(names.lastName)
  const displayName = fullName(firstName, lastName)
  await updateDoc(doc(db, 'users', user.uid), { firstName, lastName, displayName })
  if (user.displayName !== displayName) await updateProfile(user, { displayName }).catch(() => undefined)
}

/**
 * The post-sign-in onboarding answers (the member is verified by then, so the
 * doc is writable), stamped as finished. `phone` is '' when the WhatsApp card
 * was skipped.
 */
export async function completeOnboardingProfile(
  uid: string,
  data: {
    /** Written only for '' (Skip) or a number accepted without a code; a verified number is already saved by the server, and an unverified one is never passed. */
    phone?: string
    customerType: string
    customerTypeOther: string
    countryOfOrigin: string
    preferredLanguage: string
    notificationsOptIn: boolean
  }
) {
  await updateDoc(doc(db, 'users', uid), { ...data, onboardingCompletedAt: serverTimestamp() })
}

/** ISO alpha-2 (lib/profile/countryOfOrigin.ts isCountryCode). */
export async function updateUserCountryOfOrigin(uid: string, countryOfOrigin: string) {
  await updateDoc(doc(db, 'users', uid), { countryOfOrigin })
}

/** One of ISRAEL_REGIONS (lib/profile/countryOfOrigin.ts). */
export async function updateUserRegion(uid: string, israelRegion: string) {
  await updateDoc(doc(db, 'users', uid), { israelRegion })
}

/**
 * The member type from the Member type settings page (web and app). The
 * "Other" note goes through personaNote, so it's kept only for 'other' and
 * cleared for every other type.
 */
export async function updateUserCustomerType(uid: string, customerType: CustomerType, note: string) {
  await updateDoc(doc(db, 'users', uid), { customerType, customerTypeOther: personaNote(customerType, note) })
}

/**
 * The /profile "Edit profile" form (web and app) in one write: phone (E.164,
 * or '' to remove it), member type with its "Other" note (through
 * personaNote), country of origin and region in Israel ('' leaves them unset).
 */
export async function updateUserProfileDetails(
  uid: string,
  data: { phone: string; customerType: CustomerType | ''; customerTypeOther: string; countryOfOrigin: string; israelRegion: string }
) {
  await updateDoc(doc(db, 'users', uid), {
    phone: data.phone,
    customerType: data.customerType,
    customerTypeOther: personaNote(data.customerType, data.customerTypeOther),
    countryOfOrigin: data.countryOfOrigin,
    israelRegion: data.israelRegion,
  })
}

/** The account-wide push choice. A browser's own permission is separate (lib/push/pushPreference.ts). */
export async function updateUserNotificationsOptIn(uid: string, notificationsOptIn: boolean) {
  await updateDoc(doc(db, 'users', uid), { notificationsOptIn })
}

export async function updateUserLanguage(uid: string, preferredLanguage: string) {
  await updateDoc(doc(db, 'users', uid), { preferredLanguage })
}

export async function setOfferWishlisted(uid: string, offerId: string, wishlisted: boolean) {
  await updateDoc(doc(db, 'users', uid), {
    wishlistOfferIds: wishlisted ? arrayUnion(offerId) : arrayRemove(offerId),
  })
}
