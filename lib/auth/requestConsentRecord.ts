import { normalizeApiBaseUrl } from '@/lib/apiOrigin'
import { legalReviewed } from '@/lib/legal/legalReview'

// Asks the server to keep the new account's Terms acceptance (app/api/account/consent). Called when the onboarding
// wizard opens, on the website (base '') and in the app (API_BASE_URL). Never throws; resolves true once a record exists.
export async function requestConsentRecord(getIdToken: () => Promise<string>, apiBaseUrl = ''): Promise<boolean> {
  // Whether the member went through the legal reader, stamped server-side as termsScrolledAt.
  const reply = await post(getIdToken, apiBaseUrl, { legalReviewed: legalReviewed() })
  return reply?.recorded === true
}

/** The member closed the legal reader: removes the stub profile. Never throws. */
export async function requestProfileDiscard(getIdToken: () => Promise<string>, apiBaseUrl = ''): Promise<void> {
  await post(getIdToken, apiBaseUrl, { decline: true })
}

async function post(getIdToken: () => Promise<string>, apiBaseUrl: string, body: Record<string, boolean>): Promise<{ recorded?: unknown } | null> {
  try {
    const res = await fetch(`${normalizeApiBaseUrl(apiBaseUrl)}/api/account/consent`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'manual',
    })
    return res.ok ? ((await res.json()) as { recorded?: unknown }) : null
  } catch {
    // The wizard asks again before it finishes.
    return null
  }
}
