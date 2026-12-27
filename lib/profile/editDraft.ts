import { personaNote } from '@/lib/customerTypes'

/** What Edit profile holds, as compared to decide whether Cancel has anything to discard. */
export interface EditDraft {
  firstName: string
  lastName: string
  phone: string
  customerType: string
  customerTypeOther: string
  countryOfOrigin: string
  israelRegion: string
}

// Compared the way a save would store it: names and phone trimmed, the "Other" note only when the type is "other".
const comparable = (d: EditDraft) =>
  [d.firstName.trim(), d.lastName.trim(), d.phone.trim(), d.customerType, personaNote(d.customerType, d.customerTypeOther), d.countryOfOrigin, d.israelRegion]

/** True when the form differs from what it opened with (Edit profile's Cancel then asks before discarding). */
export function isProfileDraftDirty(initial: EditDraft, current: EditDraft): boolean {
  const before = comparable(initial)
  return comparable(current).some((value, i) => value !== before[i])
}
