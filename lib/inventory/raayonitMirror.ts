// Mirrors the Raayonit CATALOGUE STATE of production (production) into the staging project, so the two projects show the same cards, branches,
// categories, published / draft / archived flags and the same "Changed businesses" log. Pure (no I/O, no Firebase): the script
// (scripts/mirror-raayonit-from-prod.mts) does the reading and writing, the tests read this.
//
// What crosses, and only this: Raayonit offer cards by an ALLOWLIST of fields, the Raayonit rows of `businessChanges`, the nightly
// `raayonit_sync_logs` reports and the one `system_config/raayonit_directory_snapshot` document. Never copied: users, orders, vouchers,
// voucher pools and codes, any other `system_config` document (so not the `raayonitDisplay` feature flag), and, on a card, DEV's own
// `poolId`, stock counters, expiry and bestseller flag. The source project is only ever read.

import { PRODUCTION_FIREBASE_PROJECT_ID, STAGING_FIREBASE_PROJECT_ID } from '@/lib/firebase/envGuard'

// The project ids come from envGuard (the one module allowed to name them).
export const SOURCE_PROJECT = PRODUCTION_FIREBASE_PROJECT_ID
export const TARGET_PROJECT = STAGING_FIREBASE_PROJECT_ID

/** Why a mirror run must not start, or an empty list. The source is fixed to production (read-only) and the target to the staging project. */
export function mirrorProblems(o: { source?: string; target?: string }): string[] {
  const out: string[] = []
  if (o.source !== SOURCE_PROJECT) out.push(`the source must be ${SOURCE_PROJECT} (got ${o.source ?? 'none'})`)
  if (o.target !== TARGET_PROJECT) out.push(`the target must be ${TARGET_PROJECT} (got ${o.target ?? 'none'}): this script never writes anywhere else`)
  if (o.source && o.source === o.target) out.push('the source and the target are the same project')
  return out
}

/** The only collections / documents the script reads from the SOURCE project. */
export const SOURCE_READS = ['offers', 'businessChanges', 'raayonit_sync_logs', 'system_config/raayonit_directory_snapshot'] as const
/** Collections that must never be read from either project by the mirror. */
export const NEVER_READ = ['users', 'orders', 'vouchers', 'couponPools', 'couponCodes', 'redemptions', 'payments', 'ledger'] as const

export const OFFER_CONTENT_FIELDS = [
  'perkScope', 'universalRedemptionGuide', 'brandName', 'businessName', 'participatingChains', 'chainsCount', 'kosherBranchCount', 'mehadrinBranchCount', 'branches', 'isNationwide',
  'fulfillmentType', 'location', 'geo', 'city', 'address', 'businessLogoUrl', 'imageUrl', 'logoKind', 'title', 'description', 'originalPrice', 'offerPrice',
  'category', 'redemptionTerms', 'redemptionMethod', 'redemptionModes', 'bookingChannel', 'redemptionInstructions', 'sourceKey', 'raayonitCategory',
  'source', 'sourceUrl', 'websiteUrl', 'contactPhone', 'translations', 'businessTranslations', 'validityDays',
] as const
/** The admin's published / draft / archived decisions on a card. */
export const OFFER_STATE_FIELDS = [
  'published', 'raayonitSyncPending', 'pendingSince', 'archivedReason', 'archivedAt', 'archivedSourceKey', 'supersededBy', 'retiredAt', 'retiredReason', 'restoredAt', 'restoredBy', 'reviewRejectedAt',
] as const
const ALLOWED = [...OFFER_CONTENT_FIELDS, ...OFFER_STATE_FIELDS] as const

type Data = Record<string, unknown>
export interface MirrorContext {
  /** The card's id in the target (the production id when the target has no card for it yet). */
  targetId: string
  /** production offer id -> target offer id, for the fields that point at another card. */
  idMap: ReadonlyMap<string, string>
  /** The target's shared stocks by face value in agorot (its own pool ids). */
  poolByFace: ReadonlyMap<number, string>
}
export interface MirrorOfferPlan { id: string; create: boolean; set: Data; unset: string[]; changed: string[] }
export type MirrorOfferResult = { plan: MirrorOfferPlan } | { skip: string }

/** Timestamps compare by their milliseconds, everything else by its JSON. */
export function comparable(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && typeof (x as { toMillis?: unknown }).toMillis === 'function' ? { ms: (x as { toMillis: () => number }).toMillis() } : x)) ?? 'undefined'
}

const face = (v: Data): number => {
  const variants = Array.isArray(v.variants) ? (v.variants as Data[]) : []
  const first = variants.map((x) => Number(x.faceValueAgorot)).filter((n) => n > 0).sort((a, b) => a - b)[0]
  return first ?? Math.round((Number(v.originalPrice) || 0) * 100)
}

/** What to write on the target card for one production card: allowlisted fields only, the target's own pool ids and counters left alone. */
export function planOffer(source: Data, target: Data | null, ctx: MirrorContext): MirrorOfferResult {
  const set: Data = {}
  for (const f of ALLOWED) if (source[f] !== undefined) set[f] = source[f]
  if (typeof set.sourceKey === 'string' && set.sourceKey.startsWith('retired:')) set.sourceKey = `retired:${ctx.targetId}`
  if (typeof set.supersededBy === 'string') set.supersededBy = ctx.idMap.get(set.supersededBy) ?? set.supersededBy

  // Variants keep their face value and price, but point at the TARGET's own stock for that face value.
  const targetVariants = Array.isArray(target?.variants) ? (target!.variants as Data[]) : []
  const poolOf = (faceValue: number): string | undefined => targetVariants.find((x) => Number(x.faceValueAgorot) === faceValue)?.poolId as string | undefined ?? ctx.poolByFace.get(faceValue)
  const srcVariants = Array.isArray(source.variants) ? (source.variants as Data[]) : []
  const missing: number[] = []
  const variants = srcVariants.flatMap((v) => {
    const f = Number(v.faceValueAgorot)
    const poolId = poolOf(f)
    if (!poolId) { missing.push(f); return [] }
    return [{ ...pick(v, ['faceValueAgorot', 'priceAgorot']), poolId }]
  })
  if (srcVariants.length > 0) set.variants = variants
  const poolId = (target?.poolId as string | undefined) ?? ctx.poolByFace.get(face(source))
  if (!target) {
    if (!poolId) return { skip: `no ${TARGET_PROJECT} shared stock for face value ${face(source)} agorot` }
    set.poolId = poolId
    set.claimedCount = 0
    set.totalQuantity = null
    set.expiryDate = null
    set.isBestseller = false
    if (source.createdAt !== undefined) set.createdAt = source.createdAt
  } else if (missing.length > 0 && variants.length === 0) {
    delete set.variants
  }

  const unset = target ? ALLOWED.filter((f) => source[f] === undefined && target[f] !== undefined) : []
  const changed = target ? Object.keys(set).filter((k) => comparable(set[k]) !== comparable(target[k])) : Object.keys(set)
  return { plan: { id: ctx.targetId, create: !target, set, unset: [...unset], changed: [...changed, ...unset] } }
}

function pick(o: Data, keys: string[]): Data { return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) }

/** A `businessChanges` document for the target: the decision is kept, who made it is not, and offer ids point at the target's cards. */
export function mirrorChange(source: Data, idMap: ReadonlyMap<string, string>): Data {
  const out: Data = { ...source }
  out.decidedBy = source.decidedBy ? 'production-admin' : null
  const payload = source.payload && typeof source.payload === 'object' ? { ...(source.payload as Data) } : null
  if (payload) {
    for (const k of ['offerId', 'reuseOfferId']) if (typeof payload[k] === 'string') payload[k] = idMap.get(payload[k] as string) ?? payload[k]
    out.payload = payload
  }
  return out
}

/** Which target card a production card is: the same `raayonit:{key}` source key, else the same archived key, else the production id. */
export function targetIdFor(source: Data, sourceId: string, bySourceKey: ReadonlyMap<string, string>): string {
  const key = typeof source.sourceKey === 'string' ? source.sourceKey : ''
  const archivedKey = typeof source.archivedSourceKey === 'string' ? source.archivedSourceKey : ''
  return (key && !key.startsWith('retired:') ? bySourceKey.get(key) : undefined) ?? (archivedKey ? bySourceKey.get(archivedKey) : undefined) ?? sourceId
}
