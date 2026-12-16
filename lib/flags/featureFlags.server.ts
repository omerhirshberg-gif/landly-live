import 'server-only'
import type { Firestore } from 'firebase-admin/firestore'
import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { getAdminDb, getAdminProjectId } from '@/lib/firebase/admin'
import { FEATURE_FLAGS_DOC, resolveRaayonitComingSoon, resolveRaayonitDisplay } from './featureFlags'

// isRaayonitDisplayEnabled(): the display gate for everything Raayonit-branded (name, logo, business list, business images).
// isRaayonitComingSoonEnabled(): launch-pending mode (cards listed, "not available yet" notice, no purchase).
// Stock, sync and storage keep working whatever they say. A short in-process cache keeps them off the hot path; a flag flip
// is visible within TTL on each instance (and immediately after `resetFeatureFlagCache`).
const TTL_MS = 30_000
let cached: { at: number; display: boolean; comingSoon: boolean } | null = null

export function resetFeatureFlagCache() { cached = null }

async function readFlags(fresh = false): Promise<{ display: boolean; comingSoon: boolean }> {
  const now = Date.now()
  if (!fresh && cached && now - cached.at < TTL_MS) return cached
  let data: Record<string, unknown> | undefined
  try {
    const [collection, id] = FEATURE_FLAGS_DOC.split('/') as [string, string]
    data = (await getAdminDb().collection(collection).doc(id).get()).data()
  } catch {
    data = undefined
  }
  cached = {
    at: now,
    display: resolveRaayonitDisplay({ env: process.env.RAAYONIT_DISPLAY_ENABLED, doc: data?.raayonitDisplay, projectId: safeProjectId() }),
    comingSoon: resolveRaayonitComingSoon({ env: process.env.RAAYONIT_COMING_SOON, doc: data?.raayonitComingSoon }),
  }
  return cached
}

/** `fresh` skips this instance's 30s memory, for a read whose result is itself cached (the public offer list). */
export async function isRaayonitDisplayEnabled({ fresh = false } = {}): Promise<boolean> {
  return (await readFlags(fresh)).display
}

/**
 * The display flag for payment initiation. Read on every call (no instance memory, no data cache), so switching Raayonit off stops
 * new checkouts at once, and a failed read throws instead of falling back to the default (on): a purchase is never opened on a guess.
 */
export async function getRaayonitDisplayEnabled(db: Pick<Firestore, 'collection'> = getAdminDb()): Promise<boolean> {
  const env = process.env.RAAYONIT_DISPLAY_ENABLED
  const [collection, id] = FEATURE_FLAGS_DOC.split('/') as [string, string]
  const doc: unknown = (await db.collection(collection).doc(id).get()).data()?.raayonitDisplay
  return resolveRaayonitDisplay({ env, doc, projectId: safeProjectId() })
}

export const PUBLIC_FLAGS_TAG = 'public-flags'

// Only the document's value is cached: the env override is applied on every call, and a failed read throws so it is never cached.
const readDisplayDoc = unstable_cache(async (): Promise<unknown> => {
  const [collection, id] = FEATURE_FLAGS_DOC.split('/') as [string, string]
  return (await getAdminDb().collection(collection).doc(id).get()).data()?.raayonitDisplay ?? null
}, ['public-flags-raayonit-display'], { revalidate: 30, tags: [PUBLIC_FLAGS_TAG] })

/**
 * The display flag for what visitors are served (GET /api/public/flags and the /raayonit route gate). Read through the shared data
 * cache rather than this instance's memory, so revalidateRaayonitDisplay() reaches every instance at once. Next requests only.
 */
export async function getPublicRaayonitDisplay(): Promise<boolean> {
  let doc: unknown = null
  try {
    doc = await readDisplayDoc()
  } catch {
    doc = null
  }
  return resolveRaayonitDisplay({ env: process.env.RAAYONIT_DISPLAY_ENABLED, doc, projectId: safeProjectId() })
}

/** After the admin switch is written. { expire: 0 }: nobody is served the previous answer, not even once. */
export function revalidateRaayonitDisplay(): void {
  revalidateTag(PUBLIC_FLAGS_TAG, { expire: 0 })
  // The same string as PUBLIC_OFFERS_TAG (lib/firebase/offersCache.server.ts, which imports this file): the list is gated by the flag too.
  revalidateTag('public-offers', { expire: 0 })
  revalidatePath('/')
  revalidatePath('/categories')
  revalidatePath('/raayonit', 'layout')
  revalidatePath('/raayonit')
}

export async function isRaayonitComingSoonEnabled(): Promise<boolean> {
  return (await readFlags()).comingSoon
}

function safeProjectId(): string | undefined {
  try { return getAdminProjectId() } catch { return undefined }
}
