import { getCountries, getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js'
import type { Lang } from '@/lib/i18n/translations'
import { COUNTRY_NAMES } from '@/lib/profile/countryNames'
import { MAX_PERSONA_NOTE_LENGTH } from '@/lib/customerTypes'
import { nameFieldErrors, normalizePersonName } from './names'
import { isStrongPassword } from './passwordValidation'
import { isValidEmail } from '@/lib/validation/email'

// The post-sign-in onboarding rules, shared by the web AuthScreen and the
// mobile login screen so both ask the same questions in the same order and
// store the same values. Pure functions only — each platform owns its UI.
//
// Credentials and name come first (the Sign Up tab); these cards run once
// the member is signed in and hasn't finished onboarding: a welcome, six
// questions, then a celebration. Answers are saved when the notifications
// card is left, so the celebration only shows once they're stored.
//
// The optional marketing email opt-in has its own card ('updates'), after the
// Sign Up form rather than on it (Israeli Communications Law §30A: a separate,
// unticked, freely given consent). It starts unticked, Continue works either
// way, and it is only recorded (server-side, source 'onboarding') once setup
// finishes, so a member who never finishes stays opted out.

export type OnboardingStep = 'welcome' | 'language' | 'persona' | 'origin' | 'phone' | 'updates' | 'notifications' | 'done'

export const ONBOARDING_STEPS: readonly OnboardingStep[] = ['welcome', 'language', 'persona', 'origin', 'phone', 'updates', 'notifications', 'done']

/** Every app language, offered on the language card (each label in its own language), Hebrew last. */
export const ONBOARDING_LANGS: readonly { code: Lang; label: string; flag: string }[] = [
  { code: 'en', label: 'English', flag: '🇺🇸' },
  { code: 'ru', label: 'Русский', flag: '🇷🇺' },
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'he', label: 'עברית', flag: '🇮🇱' },
]

export function nextStep(step: OnboardingStep): OnboardingStep | null {
  return ONBOARDING_STEPS[ONBOARDING_STEPS.indexOf(step) + 1] ?? null
}

/** The card ← goes back to, or null: nothing before the welcome, and the celebration is past saving. */
export function prevStep(step: OnboardingStep): OnboardingStep | null {
  if (step === 'done') return null
  const index = ONBOARDING_STEPS.indexOf(step)
  return index > 0 ? ONBOARDING_STEPS[index - 1] : null
}

/** How far through the wizard a card is, 0 on the welcome to 1 on the celebration, for the header's progress bar. */
export function onboardingProgress(step: OnboardingStep): number {
  return ONBOARDING_STEPS.indexOf(step) / (ONBOARDING_STEPS.length - 1)
}

// ── Name ────────────────────────────────────────────────────────────────
// Kept in ./names (no libphonenumber), so pages that only greet stay light.
export { MAX_NAME_LENGTH, fullName, greetingName, nameFieldErrors, normalizePersonName, splitDisplayName, type NameFieldErrors } from './names'

// ── Identity ────────────────────────────────────────────────────────────
// A shape check only; Firebase has the final word (auth/invalid-email).
export function isPlausibleEmail(email: string): boolean {
  return isValidEmail(email.trim())
}

// ── Password ────────────────────────────────────────────────────────────
// The rule itself lives in passwordValidation.ts (also used by /reset-password).

export type SignUpField = 'firstName' | 'lastName' | 'email' | 'password' | 'confirm' | 'terms'

export type SignUpFormError =
  | 'form_fieldRequired'
  | 'onb_emailInvalid'
  | 'onb_passwordWeak'
  | 'onb_passwordMismatch'
  | 'signup_termsRequired'

export type SignUpFieldErrors = Partial<Record<SignUpField, SignUpFormError>>

/** The Sign Up form's fields in screen order, for focusing the first one with an error. */
export const SIGN_UP_FIELDS: readonly SignUpField[] = ['firstName', 'lastName', 'email', 'password', 'confirm', 'terms']

/**
 * Every Sign Up error at once, keyed by field (empty: the form can be
 * submitted). A field left blank is "required"; a filled one gets its own
 * rule: email shape, password strength, the confirmation matching.
 */
export function signUpFieldErrors(fields: {
  firstName: string
  lastName: string
  email: string
  password: string
  confirm: string
  /** The Terms of Service / Privacy Policy checkbox above "Create Account". */
  agreedToTerms: boolean
}): SignUpFieldErrors {
  const { email, password, confirm, agreedToTerms } = fields
  const errors: SignUpFieldErrors = { ...nameFieldErrors(fields) }
  if (!email.trim()) errors.email = 'form_fieldRequired'
  else if (!isPlausibleEmail(email)) errors.email = 'onb_emailInvalid'
  if (!password) errors.password = 'form_fieldRequired'
  else if (!isStrongPassword(password)) errors.password = 'onb_passwordWeak'
  if (!confirm) errors.confirm = 'form_fieldRequired'
  else if (password !== confirm) errors.confirm = 'onb_passwordMismatch'
  if (!agreedToTerms) errors.terms = 'signup_termsRequired'
  return errors
}

/** The first field with an error, in screen order, or null when there's none. */
export function firstInvalidSignUpField(errors: SignUpFieldErrors): SignUpField | null {
  return SIGN_UP_FIELDS.find((field) => errors[field]) ?? null
}

// ── Phone ───────────────────────────────────────────────────────────────
export const DEFAULT_COUNTRY: CountryCode = 'IL'

// Listed first in the picker: where most GoLandly members come from.
const PINNED: readonly CountryCode[] = ['IL', 'US', 'GB', 'FR', 'RU', 'UA', 'CA', 'AR', 'BR', 'DE', 'ES', 'AU', 'ZA']

export interface Country {
  code: CountryCode
  callingCode: string
  flag: string
}

// Regional-indicator pair: "IL" -> 🇮🇱.
export function flagEmoji(code: string): string {
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}

export function toCountry(code: CountryCode): Country {
  return { code, callingCode: getCountryCallingCode(code), flag: flagEmoji(code) }
}

let cachedCountries: { pinned: Country[]; rest: Country[] } | null = null

/** Every country libphonenumber knows: the common ones, then the rest. */
export function listCountries(): { pinned: Country[]; rest: Country[] } {
  if (!cachedCountries) {
    cachedCountries = {
      pinned: PINNED.map(toCountry),
      rest: getCountries()
        .filter((code) => !PINNED.includes(code))
        .map(toCountry),
    }
  }
  return cachedCountries
}

/**
 * The country's full name in `lang` ("Saint Lucia", never "St. Lucia" or
 * "LC"), from the checked-in table (lib/profile/countryNames.ts), so web and
 * the app agree whatever the runtime's Intl support. The ISO code only for a
 * code the table doesn't know.
 */
export function countryName(code: CountryCode, lang: Lang): string {
  return COUNTRY_NAMES[lang][code] ?? COUNTRY_NAMES.en[code] ?? code
}

/** Never offered as a country of origin (lib/profile/countryOfOrigin.ts); still in the phone code picker. */
export const EXCLUDED_ORIGINS: readonly string[] = ['PS']

/**
 * The stored E.164 number, or null if it isn't a valid number. A number
 * typed with its own "+country" prefix wins over the selected country.
 */
export function phoneToE164(country: CountryCode, input: string): string | null {
  const parsed = parsePhoneNumberFromString(input, country)
  return parsed?.isValid() ? parsed.number : null
}

/**
 * A stored number split back into the picker's country and the digits after
 * the calling code, for editing it (Expo Profile tab). Empty or unparsable
 * input starts on the default country with the raw text kept.
 */
export function splitPhone(e164: string): { country: CountryCode; national: string } {
  const parsed = e164 ? parsePhoneNumberFromString(e164) : undefined
  if (!parsed?.country) return { country: DEFAULT_COUNTRY, national: e164 }
  return { country: parsed.country, national: parsed.nationalNumber }
}

/** "+972 50 123 4567" for display; anything unparsable is shown as stored. */
export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164
}

// ── Persona ─────────────────────────────────────────────────────────────
/** The persona that reveals the optional free-text note. */
// The "Other" note rules live with the types (lib/customerTypes.ts, which
// pulls in no phone or country data); re-exported for the onboarding code.
export { MAX_PERSONA_NOTE_LENGTH, OTHER_CUSTOMER_TYPE, personaNote } from '@/lib/customerTypes'

// ── Profile ─────────────────────────────────────────────────────────────
// Kept in ./onboardingStatus (no libphonenumber), so the auth provider that
// every page loads stays light.
export { isOnboardingComplete } from './onboardingStatus'

// ── Draft ───────────────────────────────────────────────────────────────
// The answers so far and the card on screen, kept on the device (web
// localStorage, Expo AsyncStorage) while the wizard runs, so a reload or an
// app restart comes back to the same card instead of the welcome. Nothing
// reaches Firestore until the notifications card, as before.

export interface OnboardingDraft {
  step: Exclude<OnboardingStep, 'done'>
  customerType: string
  customerTypeOther: string
  /** The country the member moved from (ISO alpha-2), or '' until the origin card is answered. */
  countryOfOrigin: string
  /** The phone field's dialing country. */
  country: CountryCode
  phone: string
  /** "Skip for now" on the WhatsApp card; cleared by continuing with a number. */
  phoneSkipped: boolean
  /**
   * The number the phone card was completed for, E.164: verified by its 6-digit
   * code (the server has saved it with phoneVerified), or accepted as typed when
   * verification is off. '' until then. Only this number is ever saved by
   * the wizard, so a number edited after verifying is never persisted unverified.
   */
  verifiedPhone: string
  /** The updates card's box: false (unticked) until the member ticks it; saved only when setup finishes. */
  marketingOptIn: boolean
}

const MAX_DRAFT_FIELD_LENGTH = 64

/** Per member, so a shared browser never hands one member's answers to another. */
export function onboardingDraftKey(uid: string): string {
  return `landly_onboarding_draft_${uid}`
}

export function serializeOnboardingDraft(draft: OnboardingDraft): string {
  return JSON.stringify(draft)
}

/**
 * The stored draft, or null when there's none or it can't be trusted (bad
 * JSON, an unknown card, wrong types). Never resumes on the celebration:
 * that card only shows once the answers are saved.
 */
export function parseOnboardingDraft(raw: string | null | undefined): OnboardingDraft | null {
  if (!raw) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const d = value as Record<string, unknown>
  const text = (v: unknown, max = MAX_DRAFT_FIELD_LENGTH) => (typeof v === 'string' && v.length <= max ? v : null)
  const step = d.step
  if (typeof step !== 'string' || step === 'done' || !ONBOARDING_STEPS.includes(step as OnboardingStep)) return null
  const customerType = text(d.customerType)
  const customerTypeOther = text(d.customerTypeOther, MAX_PERSONA_NOTE_LENGTH)
  const phone = text(d.phone)
  // Drafts saved before the phone card verified numbers resume with none verified.
  const verifiedPhone = text(d.verifiedPhone ?? '')
  const country = typeof d.country === 'string' && isSupportedCountry(d.country) ? d.country : null
  // Drafts saved before the origin card have no countryOfOrigin: they resume with it unanswered.
  // One that's no longer offered (EXCLUDED_ORIGINS) resumes unanswered too.
  const origin = d.countryOfOrigin ?? ''
  let countryOfOrigin: string | null = null
  if (typeof origin === 'string') {
    if (EXCLUDED_ORIGINS.includes(origin)) countryOfOrigin = ''
    else if (origin === '' || isSupportedCountry(origin)) countryOfOrigin = origin
  }
  if (customerType === null || customerTypeOther === null || phone === null || verifiedPhone === null || country === null || countryOfOrigin === null || typeof d.phoneSkipped !== 'boolean') return null
  // Only an explicit true counts as a tick: drafts saved before the updates card (or holding anything else) resume unticked.
  const marketingOptIn = d.marketingOptIn === true
  return { step: step as OnboardingDraft['step'], customerType, customerTypeOther, countryOfOrigin, country, phone, phoneSkipped: d.phoneSkipped, verifiedPhone, marketingOptIn }
}

/**
 * The phone the wizard writes when it finishes: the number the card was
 * completed for (verified, or accepted while verification is off), '' for Skip,
 * and undefined to leave `phone` alone. A number typed after verifying another
 * is never saved, and Skip after verifying keeps the verified number rather
 * than clearing it under a `phoneVerified` flag only the server can reset.
 */
export function onboardingPhoneToSave(draft: Pick<OnboardingDraft, 'phoneSkipped' | 'verifiedPhone'>): string | undefined {
  if (draft.verifiedPhone) return draft.verifiedPhone
  return draft.phoneSkipped ? '' : undefined
}
