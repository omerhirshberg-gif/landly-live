import 'server-only'
import { clientIp } from '@/lib/auth/clientIp'
import { createWindowCounter } from '@/lib/auth/windowCounter'
import { isDurablyLimited } from '@/lib/auth/durableRateLimit.server'

// Per-IP fixed windows for the public passkey sign-in routes. A per-process count refuses first (it costs nothing), then the
// same window is held in Firestore (durableRateLimit.server.ts) so every serverless instance shares one ceiling. Options are
// fetched on every visit to the sign-in tab (the email field's autofill), so that budget is generous; verifying is the one an
// attacker would hammer.
const WINDOW_MS = 60 * 1000
const LIMITS = { options: 60, verify: 20 } as const
const counters = { options: createWindowCounter(WINDOW_MS), verify: createWindowCounter(WINDOW_MS) }

export async function isPasskeyRateLimited(scope: keyof typeof LIMITS, request: Request, now = Date.now()): Promise<boolean> {
  const ip = clientIp(request)
  if (counters[scope].hit(ip, now) > LIMITS[scope]) return true
  return isDurablyLimited({ scope: `passkey-${scope}`, key: ip, max: LIMITS[scope], windowMs: WINDOW_MS }, now)
}
