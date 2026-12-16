import 'server-only'
import { clientIp } from '@/lib/auth/clientIp'
import { createWindowCounter } from '@/lib/auth/windowCounter'
import { isDurablyLimited } from '@/lib/auth/durableRateLimit.server'

// A floor against one client running up Geocoding calls by walking coordinates (cache hits don't count, and the Cloud
// Console's daily quota is the cap). A per-process count refuses first; the same window then lives in Firestore
// (durableRateLimit.server.ts), so a second instance or a cold start can't hand out a fresh budget.
const WINDOW_MS = 10 * 60 * 1000

export function createIpRateLimiter(max: number, scope = 'geo-reverse'): (request: Request) => Promise<boolean> {
  const counter = createWindowCounter(WINDOW_MS)
  return async (request) => {
    const key = clientIp(request)
    if (counter.hit(key) > max) return true
    return isDurablyLimited({ scope, key, max, windowMs: WINDOW_MS, failClosed: true })
  }
}
