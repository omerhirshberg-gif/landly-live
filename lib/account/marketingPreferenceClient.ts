import { normalizeApiBaseUrl } from '@/lib/apiOrigin'

/** The Settings marketing switch (website: base ''; app: API_BASE_URL). Never throws; true once the server saved it. */
export async function requestMarketingPreference(getIdToken: () => Promise<string>, optIn: boolean, apiBaseUrl = ''): Promise<boolean> {
  try {
    const res = await fetch(`${normalizeApiBaseUrl(apiBaseUrl)}/api/account/marketing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ optIn }),
      redirect: 'manual',
    })
    return res.ok
  } catch {
    return false
  }
}
