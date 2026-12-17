import type { Lang } from '../i18n/translations'
import type { PushPlatform } from './pushTokens'

// Talks to /api/push/tokens. Shared by the website ('' as the origin) and the Expo app (its API_BASE_URL), so no
// Firebase or DOM imports.

const TIMEOUT_MS = 10_000
const url = (base: string) => `${base}/api/push/tokens`

async function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await work(controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

/** Whether this deployment offers push, or null when it couldn't be asked: only a real answer is worth remembering. */
export async function fetchPushFlag(base = ''): Promise<boolean | null> {
  try {
    return await withTimeout(async (signal) => {
      const response = await fetch(url(base), { signal, cache: 'no-store' })
      if (!response.ok) return null
      const { enabled } = (await response.json()) as { enabled?: unknown }
      return typeof enabled === 'boolean' ? enabled : null
    })
  } catch {
    return null
  }
}

/** Whether this deployment offers push. False on any failure: a row that may not work is not shown. */
export async function fetchPushEnabled(base = ''): Promise<boolean> {
  return (await fetchPushFlag(base)) === true
}

async function send(method: 'POST' | 'DELETE', getIdToken: () => Promise<string>, body: object, base: string): Promise<boolean> {
  try {
    const idToken = await getIdToken()
    return await withTimeout(async (signal) => {
      const response = await fetch(url(base), {
        method,
        signal,
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return response.ok
    })
  } catch {
    return false
  }
}

export function registerPushDevice(
  getIdToken: () => Promise<string>,
  device: { token: string; platform: PushPlatform; deviceId: string; lang: Lang },
  base = '',
): Promise<boolean> {
  return send('POST', getIdToken, device, base)
}

export function unregisterPushDevice(getIdToken: () => Promise<string>, deviceId: string, base = ''): Promise<boolean> {
  return send('DELETE', getIdToken, { deviceId }, base)
}

/** Sign-out waits for its cleanup at most this long. */
export const SIGN_OUT_CLEANUP_MS = 2500

export function atMost(work: Promise<unknown>, ms = SIGN_OUT_CLEANUP_MS): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    work.catch(() => undefined).finally(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}
