// "This person just went through the legal reader", carried from the sign-up form to the onboarding wizard and the
// consent request. Memory first; sessionStorage (web) keeps it across a Google/Apple full-page redirect.

const KEY = 'landly_legal_reviewed'
let reviewed = false

export function markLegalReviewed(): void {
  reviewed = true
  try {
    globalThis.sessionStorage?.setItem(KEY, '1')
  } catch {
    // Storage blocked: memory still holds it for this page
  }
}

/** A sign-in from the Sign In tab: whatever was read before belongs to another attempt. */
export function clearLegalReview(): void {
  reviewed = false
  try {
    globalThis.sessionStorage?.removeItem(KEY)
  } catch {
    // Storage blocked: nothing was stored
  }
}

export function legalReviewed(): boolean {
  if (reviewed) return true
  try {
    return globalThis.sessionStorage?.getItem(KEY) === '1'
  } catch {
    return false
  }
}
