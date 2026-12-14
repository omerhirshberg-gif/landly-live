import { normalizeApiBaseUrl } from '../apiOrigin'

// The clients' side of app/api/vouchers/[voucherId]/cancel-request: the website passes '' (same origin), the app its
// API_BASE_URL. No redirects (one to another host would drop the Authorization header).
const TIMEOUT_MS = 20_000

export const CANCEL_REASON_MAX = 1000

async function call(idToken: string, voucherId: string, apiBaseUrl: string, body?: object): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(`${normalizeApiBaseUrl(apiBaseUrl)}/api/vouchers/${encodeURIComponent(voucherId)}/cancel-request`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${idToken}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
      redirect: 'manual',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

/** Whether a request for this voucher is already with the team. False when it can't be told. */
export async function hasCancelRequest(idToken: string, voucherId: string, apiBaseUrl: string): Promise<boolean> {
  try {
    const res = await call(idToken, voucherId, apiBaseUrl)
    return res.ok && (await res.json())?.requested === true
  } catch {
    return false
  }
}

export interface CancelRequestInput {
  confirm: boolean
  extended: boolean
  reason: string
  lang: string
}

/** True when the team has the request (a repeat of one already sent counts). */
export async function sendCancelRequest(idToken: string, voucherId: string, input: CancelRequestInput, apiBaseUrl: string): Promise<boolean> {
  try {
    return (await call(idToken, voucherId, apiBaseUrl, input)).ok
  } catch {
    return false
  }
}
