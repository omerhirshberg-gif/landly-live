import { NextResponse } from 'next/server'
import { corsHeaders } from '@/lib/auth/cors'
import { getPublicRaayonitDisplay } from '@/lib/flags/featureFlags.server'

// The display flags the website and the app read, so a wallet card, an email-less screen or a pass preview can choose between
// Raayonit's attribution and the neutral multi-chain label. Public by design (a boolean); the server also gates the data itself.
// Never CDN-cached: the Firestore read is cached server-side under the `public-flags` tag, which the admin switch expires.
export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request, 'GET, OPTIONS') })
}

export async function GET(request: Request) {
  const cors = corsHeaders(request, 'GET, OPTIONS')
  try {
    return NextResponse.json({ raayonitDisplay: await getPublicRaayonitDisplay() }, { headers: { ...cors, 'Cache-Control': 'no-store' } })
  } catch {
    // An unreadable flag leaves the default (on), the same as the server's own resolution.
    return NextResponse.json({ raayonitDisplay: true }, { headers: { ...cors, 'Cache-Control': 'no-store' } })
  }
}
