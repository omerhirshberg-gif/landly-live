// A per-process fixed-window counter: the cheap first check in front of a durable limiter (durableRateLimit.server.ts). It only
// ever REFUSES early, to spare a Firestore transaction for a caller that is already over; the durable window is the ceiling that
// every serverless instance shares. Expired entries are swept at most every SWEEP_MS (not on every call, which walked the whole
// map per request), and the map is capped, so a flood of unique keys can neither stall a request nor grow without bound.
const SWEEP_MS = 30_000
const MAX_KEYS = 10_000

export function createWindowCounter(windowMs: number) {
  const entries = new Map<string, { count: number; resetAt: number }>()
  let sweptAt = 0
  return {
    /** Counts this attempt and returns the count in the current window. */
    hit(key: string, now = Date.now()): number {
      if (now - sweptAt >= SWEEP_MS || entries.size >= MAX_KEYS) {
        sweptAt = now
        for (const [k, entry] of entries) if (now >= entry.resetAt) entries.delete(k)
        // Still full of live keys: drop the oldest rather than refuse to count a new one.
        if (entries.size >= MAX_KEYS) for (const k of entries.keys()) { entries.delete(k); if (entries.size < MAX_KEYS) break }
      }
      const entry = entries.get(key)
      if (!entry || now >= entry.resetAt) {
        entries.set(key, { count: 1, resetAt: now + windowMs })
        return 1
      }
      entry.count += 1
      return entry.count
    },
    resetAtOf(key: string): number | null {
      return entries.get(key)?.resetAt ?? null
    },
    get size() {
      return entries.size
    },
  }
}
