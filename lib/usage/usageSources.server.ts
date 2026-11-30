import 'server-only'
import { randomUUID } from 'node:crypto'
import { getAdminDb, getAdminProjectId } from '@/lib/firebase/admin'
import { PRODUCTION_FIREBASE_PROJECT_ID, STAGING_FIREBASE_PROJECT_ID } from '@/lib/firebase/envGuard'
import { mirrorConfig, type MirrorConfig } from '@/lib/inventory/raayonitMirrorProtocol'
import { getUsdIlsRate } from './exchangeRate.server'
import { loadFixedSubscriptions } from './fixedSubscriptions.server'
import { QUOTA_FIELD, sumLifetime } from './quota'
import { loadTranzilaUsage } from './tranzilaCost.server'
import {
  USAGE_PEER_FROM_HEADER, USAGE_PEER_HOP_HEADER, USAGE_PEER_NONCE_HEADER, USAGE_PEER_PATH, USAGE_PEER_SIG_HEADER, USAGE_PEER_TS_HEADER, signUsagePeer,
} from './usagePeerProtocol'
import { buildUnifiedReport, parseUsageSource, peerSide, type SourceState, type UsageReport, type UsageScope, type UsageSide, type UsageSource } from './usageReport'
import { countersOf, mergeUsageData, QUOTA_DOC_ID, USAGE_COLLECTION, USAGE_SHARDS, usageEnvOf, usageMonthOfDocId, usageShardId } from './usageTypes'

// Where a usage report's units come from: this deployment's own project (Firestore, through getAdminDb()) and the other environment's, read over the
// signed peer bridge (usagePeerProtocol.ts). The peer is optional: unconfigured or unreachable, the report is built from the local units alone.

const MAX_MONTHS = 24
const PEER_TIMEOUT_MS = 6000

/** The month's counters belong to another Firebase project than this deployment's. */
export class ForeignProjectError extends Error {
  constructor(public readonly month: string, public readonly named: string, public readonly projectId: string) {
    super(`${USAGE_COLLECTION}/${month} names project ${named}, not ${projectId}`)
  }
}

/** This deployment's own units for a month. Never reads the other project. */
export async function loadLocalUsageSource(month: string): Promise<UsageSource> {
  const db = getAdminDb()
  const projectId = getAdminProjectId()
  // One list read serves the month picker, the lifetime sums and the quota document (only the fields they need); the month shown is its own read.
  // The month is its legacy document plus its write shards (usageTypes.ts); all are read together and added up.
  const monthRefs = [db.collection(USAGE_COLLECTION).doc(month), ...Array.from({ length: USAGE_SHARDS }, (_, shard) => db.collection(USAGE_COLLECTION).doc(usageShardId(month, shard)))]
  const [monthSnaps, list, subscriptions, tranzila] = await Promise.all([
    db.getAll(...monthRefs),
    db.collection(USAGE_COLLECTION).select('projectId', 'gateway019.smsOtpSent', 'gateway019.whatsappOtpSent', QUOTA_FIELD.sms, QUOTA_FIELD.whatsapp).get(),
    loadFixedSubscriptions(),
    loadTranzilaUsage(db, month),
  ])
  const data = mergeUsageData(monthSnaps.filter((snap) => snap.exists).map((snap) => snap.data()))
  if (data?.projectId && data.projectId !== projectId) throw new ForeignProjectError(month, String(data.projectId), projectId)
  const docs = list.docs.map((doc) => ({ id: doc.id, data: doc.data?.() }))
  const months = [...new Set(docs.map((doc) => usageMonthOfDocId(doc.id)).filter((id): id is string => !!id))].sort().reverse().slice(0, MAX_MONTHS)
  // Documents of another project never count toward this one's totals.
  const own = docs.filter((doc) => {
    const named = (doc.data as { projectId?: unknown } | undefined)?.projectId
    return !named || named === projectId
  })
  const quotaDoc = own.find((doc) => doc.id === QUOTA_DOC_ID)?.data as Record<string, unknown> | undefined
  const stored = (field: string) => (typeof quotaDoc?.[field] === 'number' ? (quotaDoc[field] as number) : undefined)
  return {
    projectId,
    month,
    months,
    counters: countersOf(data),
    lifetime: sumLifetime(own),
    lifetimeBefore: sumLifetime(own, month),
    quota: { ...(stored(QUOTA_FIELD.sms) !== undefined ? { sms: stored(QUOTA_FIELD.sms) } : {}), ...(stored(QUOTA_FIELD.whatsapp) !== undefined ? { whatsapp: stored(QUOTA_FIELD.whatsapp) } : {}) },
    tranzila,
    subscriptions,
  }
}

export interface PeerDeps { config?: MirrorConfig | null; fetcher?: typeof fetch; now?: () => number; nonce?: () => string }
export type PeerResult = { status: 'peer'; source: UsageSource } | { status: 'unavailable' | 'unconfigured'; source: null; error?: string }

const projectOf = (side: UsageSide) => (side === 'prod' ? PRODUCTION_FIREBASE_PROJECT_ID : STAGING_FIREBASE_PROJECT_ID)

/** One signed GET to the other environment. Never throws; whatever goes wrong is `unavailable`, and an answer for the wrong project is refused. */
export async function fetchPeerUsageSource(month: string, own: UsageSide, deps: PeerDeps = {}): Promise<PeerResult> {
  const cfg = deps.config === undefined ? mirrorConfig() : deps.config
  if (!cfg) return { status: 'unconfigured', source: null }
  const ts = String((deps.now ?? Date.now)())
  const nonce = (deps.nonce ?? randomUUID)()
  try {
    const res = await (deps.fetcher ?? fetch)(`${cfg.peerUrl}${USAGE_PEER_PATH}?month=${encodeURIComponent(month)}`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(PEER_TIMEOUT_MS),
      headers: {
        [USAGE_PEER_HOP_HEADER]: '1',
        [USAGE_PEER_FROM_HEADER]: own,
        [USAGE_PEER_TS_HEADER]: ts,
        [USAGE_PEER_NONCE_HEADER]: nonce,
        [USAGE_PEER_SIG_HEADER]: signUsagePeer(cfg.secret, own, month, ts, nonce),
        // Lets this call through Vercel Deployment Protection on a Preview / DEV deployment.
        ...(cfg.bypass ? { 'x-vercel-protection-bypass': cfg.bypass } : {}),
      },
    })
    const json = (await res.json().catch(() => null)) as unknown
    if (!res.ok) return { status: 'unavailable', source: null, error: `HTTP ${res.status}` }
    const source = parseUsageSource(json)
    if (!source || source.month !== month) return { status: 'unavailable', source: null, error: 'bad answer' }
    // The answer must be the OTHER environment's project: never show one environment's counters as the other's.
    if (source.projectId !== projectOf(peerSide(own))) return { status: 'unavailable', source: null, error: 'wrong project' }
    return { status: 'peer', source }
  } catch (error) {
    return { status: 'unavailable', source: null, error: (error as Error).message }
  }
}

export interface UnifiedDeps extends PeerDeps { local?: (month: string) => Promise<UsageSource>; fx?: typeof getUsdIlsRate }

/**
 * One month's report for `scope`, priced at the live USD/ILS rate: shared by /api/admin/usage, the monthly costs cron and the manual send.
 * The local project and the peer are read in parallel; a peer that cannot be read leaves the local figures with a status, never an error.
 */
export async function loadUnifiedUsageReport(month: string, scope: UsageScope = 'combined', deps: UnifiedDeps = {}): Promise<UsageReport> {
  const projectId = getAdminProjectId()
  const environment = usageEnvOf(projectId)
  const own: UsageSide = environment === 'prod' ? 'prod' : 'dev'
  const other = peerSide(own)
  const [local, peer, fx] = await Promise.all([(deps.local ?? loadLocalUsageSource)(month), fetchPeerUsageSource(month, own, deps), (deps.fx ?? getUsdIlsRate)()])
  const sides = { [own]: local, [other]: peer.source } as Record<UsageSide, UsageSource | null>
  const sources = {
    [own]: { status: 'local', projectId: local.projectId },
    [other]: { status: peer.status, projectId: peer.source?.projectId ?? null },
  } as Record<UsageSide, SourceState>
  return buildUnifiedReport({ month, scope, own, environment, sides, sources, fx })
}
