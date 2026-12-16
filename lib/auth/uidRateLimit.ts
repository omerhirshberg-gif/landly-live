import 'server-only'
import { NextResponse } from 'next/server'
import { createWindowCounter } from '@/lib/auth/windowCounter'
import { isDurablyLimited } from '@/lib/auth/durableRateLimit.server'

// A per-process fixed window first (a cheap refusal that costs nothing), then
// the same window in Firestore for every scope (lib/auth/durableRateLimit.server.ts),
// so a cold start or another instance can't reset it. Both business routes share a budget.
// "Sign out of all devices" gets a small one: a member needs it once.
// Email/phone changes from the profile share one budget across their routes.
// The passkey Settings routes (add, list, remove) share one too.
const WINDOW_MS = 60 * 1000
const limits = { payment: 10, business: 60, sessions: 5, contact: 10, passkeys: 20, wallet: 10, balance: 10, push: 30 } as const
// Scopes that start a payment or send a code are refused when Firestore can't hold the count.
const FAIL_CLOSED = new Set<keyof typeof limits>(['payment', 'contact'])
const counters = Object.fromEntries(Object.keys(limits).map((scope) => [scope, createWindowCounter(WINDOW_MS)])) as Record<keyof typeof limits, ReturnType<typeof createWindowCounter>>

function tooMany(retryAfterSeconds: number) {
  return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } })
}

export async function checkUidRateLimit(scope: keyof typeof limits, uid: string): Promise<NextResponse | null> {
  const counter = counters[scope]
  // The per-process count refuses first (no Firestore write for a caller already over).
  if (counter.hit(uid) > limits[scope]) {
    return tooMany(Math.max(1, Math.ceil(((counter.resetAtOf(uid) ?? Date.now() + WINDOW_MS) - Date.now()) / 1000)))
  }
  // Every scope is also held in Firestore, so a second instance or a cold start never hands out a fresh budget.
  if (await isDurablyLimited({ scope, key: uid, max: limits[scope], windowMs: WINDOW_MS, failClosed: FAIL_CLOSED.has(scope) })) return tooMany(Math.ceil(WINDOW_MS / 1000))
  return null
}
