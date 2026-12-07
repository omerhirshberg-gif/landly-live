import 'server-only'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { officialBrandName } from './raayonitBrandNames'
import { indexUrl, networkUrl, parseNetworkIndex, parseNetworkPage, RAAYONIT_BASE, RAAYONIT_VOUCHER_NUM, type RaayonitBrand } from './raayonitCatalog'
import { backfillHotelChannels, bundledCatalog, syncRaayonitCatalog, type SnapshotBrand, type TranslateBatch } from './raayonitCatalogSync'
import { classifyAdded, diffCatalog, identitiesOf, isArchivedCard, parseLiveDirectory, type AddedKind, type CatalogDiff, type ExistingCard, type LiveDirectory, type LiveEntry } from './raayonitLiveDiff'
import { brandOfRow, groupListing, isSuspended, parseSupplierInfo, type ListingRow, type SupplierInfo } from './raayonitListing'
import { finalizeCatalog } from './raayonitSanitize'
import { parsePrintList, printIdentitySet, printListUrl, printProblem } from './raayonitPrintList'
import { applyPrintReconcile, planPrintReconcile, readReconCards } from './raayonitPrintReconcile'
import { sendSyncAlert, type AlertOutcome } from './raayonitSyncAlert'
import { brandSourceKey } from './raayonitMigration'
import { branchDrift, type DriftReport } from './raayonitBranchDrift'
import { applySafeToCards, driftRecords } from './raayonitDriftApply'
import { parseStructuredChanges, type StructuredChange } from './raayonitChangeLabels'
import { coveringCards, isNetworkKey, redundantNetworkCards, redundantRetireFields } from './raayonitRedundantNetwork'
import { mergeNetworkMembers, networkMembership, networkRefs } from './raayonitNetworkMembers'
import { applyStaleSettle, planStaleSettle, readPendingChanges, type StaleReason } from './raayonitStaleChanges'
import { methodChanges, methodFingerprint, methodStructured, recordBusinessChanges, snapshotOf, SNAPSHOT_DOC, type ChangeSource, type MethodSnapshot, type RecordedChange } from './ledger/businessChanges'

// The daily Raayonit "תו על" sync, shared by the cron route, the admin button and the CLI. It reads the one live directory page,
// diffs it against the cards we hold, and writes ONLY the difference:
//   unchanged            nothing (no offer write, no translation call);
//   added / back after removal / removed / redemption method changed
//                        recorded in businessChanges as PENDING. Nothing is published, archived or rewritten by the sync itself:
//                        an admin approves each change (lib/inventory/ledger/businessChangeApproval.ts), and only while
//                        isRaayonitDisplayEnabled(). Approving an addition publishes a known brand or stages an unknown one as
//                        a draft; approving a removal soft-archives the card (never deleted, so vouchers keep working).
// A safety guard stops the run, with no offer written, when the page looks wrong or the change is implausibly large.
// Raayonit's PRINT page (the "הדפסה" button, raayonitPrintList.ts) is read first and is the source of truth for which businesses are listed
// and under which section: it fixes each card's categories (raayonitPrintReconcile.ts) and hides a card whose business it no longer lists. An
// HTTP error, a non-HTML answer or fewer than MIN_PRINT_ROWS rows stops the run before anything is read or written.

export const MIN_LIVE_ROWS = 150
export const MIN_LIVE_BRANDS = 150
export const MAX_REMOVALS = 15
export const REMOVAL_FRACTION = 0.1
export const MAX_ADDITIONS = 25
/** Shown when a project holds no Raayonit cards at all: nothing to diff against, so every live brand would look new. Not a change on Raayonit's side. */
export const EMPTY_CATALOGUE_REASON = 'no Raayonit cards exist in this project yet: run the catalogue promotion/seed script first (the live directory is unchanged)'
export const LOG_COLLECTION = 'raayonit_sync_logs'
const LOCK_STALE_MS = 15 * 60 * 1000
const UA = 'Mozilla/5.0 (compatible; GoLandlyCatalogSync)'
const CHUNK = 200

export type SyncStatus = 'ok' | 'aborted_guard' | 'error' | 'skipped'

export interface SyncReport {
  /** The Asia/Jerusalem calendar day, YYYY-MM-DD: also the nightly run's log document id. */
  date: string
  /** The log document's id: the day for the nightly run, `{day}_manual_{HHmmss}` (Jerusalem time) for a manual one, so it never overwrites the nightly report. */
  logId?: string
  status: SyncStatus
  dry: boolean
  /** Hotel cards that had no booking channel and got one from Raayonit tonight (lib/inventory/raayonitCatalogSync.ts). */
  hotelChannels?: { written: number; skipped: string[] }
  abortReason?: string
  /** The NetworkNum keys that matched no card when the unknown-pages guard fired (the abort reason lists the first of them). */
  unresolved?: string[]
  /** Branch-level drift against the live listing and the closures that hit only some of a business's branches. Report only: no card is changed by it. */
  drift?: DriftReport
  skipped?: 'already-ran' | 'in-progress'
  startedAt: string
  finishedAt: string
  counts: { rows: number; liveBrands: number; existing: number; added: number; addedKnown: number; pendingReview: number; reactivated: number; archived: number; unchanged: number; changesRecorded?: number; updated?: number; /** Cards whose phones, kosher flags or new branches the sync applied itself. */ autoApplied?: number; /** Changes recorded this run that wait for an admin's approval (removals). */ needsApproval?: number; /** Stale pending changes closed before recording. */ settled?: number; /** Redundant network cards retired or skipped. */ redundant?: number; /** Changes not recorded again: one still pending, or the same content an admin dismissed. */ suppressed?: number }
  added: { key: string; nameHe: string; nameEn: string; kind: AddedKind; category: string; branchCount?: number }[]
  reactivated: { key: string; nameHe: string; kind: AddedKind; category?: string; branchCount?: number }[]
  archived: { id: string; nameHe: string }[]
  /** Businesses whose branches, phones or kosher flags changed since the card was built (new this run only), for the email and the admin tab. */
  updated?: { key: string; nameHe: string; summary: string; details: string[]; /** The same changes as language-neutral records, for the Hebrew before/after table. */ changes?: StructuredChange[] }[]
  /** What the print page changed: cards re-categorised, cards hidden because the print page no longer lists them, print rows no card matches. */
  print?: { rows: number; sections: number; updated: number; hidden: number; unlisted: number; hiddenNames: string[]; recategorised: { nameHe: string; from?: string; to: string }[] }
  /** Network cards that only group businesses we hold as their own cards (raayonitRedundantNetwork.ts): retired, or not added / revived. */
  redundant?: { key: string; nameHe: string; coveredBy: string[]; retired: boolean; id?: string }[]
  /** Pending changes nobody can decide any more, closed before this run recorded anything (raayonitStaleChanges.ts). */
  settled?: { id: string; nameHe: string; reason: StaleReason }[]
  alert?: AlertOutcome
}

export interface DailySyncDeps {
  fetcher?: typeof fetch
  now?: () => Date
  /** Cloud Translation for the new brands' fine print; unset leaves it in Hebrew. */
  translateBatch?: TranslateBatch
  notify?: (report: SyncReport) => Promise<AlertOutcome>
  origin?: string
}

export interface DailySyncOptions {
  /** Fill in the booking channel of hotel cards that have none (default on). Off in tests whose fake directory has no hotel panes. */
  hotelChannels?: boolean
  dry?: boolean
  /** Take the day's lock: a run that already succeeded today (or is running) is skipped. The cron sets it; the admin button does not. */
  guarded?: boolean
  /** Apply a change a guard would stop (the admin's explicit confirmation). */
  force?: boolean
  /** Who started the run, shown in Admin > Changed businesses. Defaults to the nightly run when guarded (the cron), otherwise manual. */
  source?: ChangeSource
}

/** The Asia/Jerusalem calendar day and hour of an instant. */
export function jerusalemClock(at: Date): { date: string; hour: number; minute: number; second: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) }
}

/** The run log's document id: the day for the nightly (guarded) run, `{day}_manual_{HHmmss}` for any other, so a manual run keeps the nightly report. */
export function syncLogId(at: Date, guarded: boolean): string {
  const c = jerusalemClock(at)
  const two = (n: number) => String(n).padStart(2, '0')
  return guarded ? c.date : `${c.date}_manual_${two(c.hour)}${two(c.minute)}${two(c.second)}`
}

const cardOf = (id: string, d: FirebaseFirestore.DocumentData): ExistingCard => ({
  id,
  sourceKey: typeof d.sourceKey === 'string' ? d.sourceKey : '',
  brandName: String(d.brandName ?? ''),
  nameEn: typeof d.businessTranslations?.en?.businessName === 'string' ? d.businessTranslations.en.businessName : undefined,
  published: d.published !== false,
  pending: d.raayonitSyncPending === true,
  archivedReason: typeof d.archivedReason === 'string' ? d.archivedReason : undefined,
  archivedSourceKey: typeof d.archivedSourceKey === 'string' ? d.archivedSourceKey : undefined,
  restored: !!d.restoredAt,
  retiredReason: typeof d.retiredReason === 'string' ? d.retiredReason : undefined,
  superseded: typeof d.supersededBy === 'string' && d.supersededBy !== '',
  rejected: d.reviewRejectedAt instanceof Timestamp,
  category: typeof d.category === 'string' ? d.category : undefined,
  branchLocks: d.branchLocks && typeof d.branchLocks === 'object' ? (d.branchLocks as Record<string, 'keep' | 'removed'>) : undefined,
  reviewedHashes: Array.isArray(d.reviewedHashes) ? d.reviewedHashes.filter((h: unknown): h is string => typeof h === 'string') : undefined,
  branches: Array.isArray(d.branches) ? d.branches.filter((b: unknown): b is Record<string, unknown> => !!b && typeof b === 'object').map((b: Record<string, unknown>) => ({ name: String(b.name ?? ''), address: String(b.address ?? ''), phone: String(b.phone ?? ''), kosher: b.kosher === true, ...(b.kosher === true && (b.kosherLevel === 'kosher' || b.kosherLevel === 'mehadrin') ? { kosherLevel: b.kosherLevel } : {}) })) : undefined,
})

export async function readExisting(db: Firestore): Promise<ExistingCard[]> {
  const snap = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
  return snap.docs.map((d) => cardOf(d.id, d.data()))
}

// Raayonit's site belongs to a third party: real requests to it leave at least a second apart (a promise chain, so the parallel detail
// fetches below queue up too). An injected fetcher (the tests) is not throttled.
let lastRequest: Promise<void> = Promise.resolve()
const politely = () => { const turn = lastRequest.then(() => new Promise<void>((r) => setTimeout(r, 1000))); lastRequest = turn; return turn }

async function getText(fetcher: typeof fetch, url: string, init?: RequestInit): Promise<{ text: string; contentType: string }> {
  let last: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (fetcher === globalThis.fetch) await politely()
      const res = await fetcher(url, { cache: 'no-store', ...init, headers: { 'user-agent': UA, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return { text: await res.text(), contentType: res.headers.get('content-type') ?? '' }
    } catch (err) {
      last = err
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500))
    }
  }
  throw last instanceof Error ? last : new Error(String(last))
}

/** Why a fetched page cannot be trusted as the directory, or null when it can. Pure. */
export function pageProblem(live: Pick<LiveDirectory, 'rows' | 'sections' | 'entries'>, html: string): string | null {
  if (!html.includes('תו על')) return 'the page does not mention תו על'
  if (live.sections.length < 5) return `only ${live.sections.length} sections were found`
  if (live.rows.length < MIN_LIVE_ROWS) return `only ${live.rows.length} listing rows were found (minimum ${MIN_LIVE_ROWS})`
  if (live.entries.length < MIN_LIVE_BRANDS) return `only ${live.entries.length} brands were found (minimum ${MIN_LIVE_BRANDS})`
  return null
}

/** Why a project with no active cards cannot be diffed, or null. Pure. */
export function emptyCatalogueProblem(activeCards: number): string | null {
  return activeCards === 0 ? EMPTY_CATALOGUE_REASON : null
}

/** The guard text for too many unmatched network pages: the count, the limit and the first keys, so the cause is visible in the log. Pure. */
export function unknownPagesProblem(keys: readonly string[]): string {
  const shown = keys.slice(0, 30).join(', ')
  return `${keys.length} unknown network pages (limit ${MAX_ADDITIONS}), NetworkNum: ${shown}${keys.length > 30 ? ', …' : ''}`
}

/** Why the size of the change is implausible, or null. Pure. */
export function changeProblem(diff: Pick<CatalogDiff, 'removed' | 'added' | 'reactivated'>, activeCards: number): string | null {
  const cap = Math.min(MAX_REMOVALS, Math.max(1, Math.ceil(activeCards * REMOVAL_FRACTION)))
  if (diff.removed.length > cap) return `${diff.removed.length} brands would be archived (limit ${cap})`
  if (diff.added.length + diff.reactivated.length > MAX_ADDITIONS) return `${diff.added.length + diff.reactivated.length} brands would be added (limit ${MAX_ADDITIONS})`
  return null
}

const emptyCounts = (): SyncReport['counts'] => ({ rows: 0, liveBrands: 0, existing: 0, added: 0, addedKnown: 0, pendingReview: 0, reactivated: 0, archived: 0, unchanged: 0 })

/** The detail panes (image, notes, description) of some listing rows, four at a time. A pane that fails only leaves that row without its notes. */
async function detailPanes(fetcher: typeof fetch, rows: readonly ListingRow[]): Promise<Map<string, SupplierInfo>> {
  const infos = new Map<string, SupplierInfo>()
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(rows.slice(i, i + 4).map(async (row) => {
      try {
        const body = new URLSearchParams({ rid: row.rowId, vid: String(RAAYONIT_VOUCHER_NUM), sid: row.sid })
        infos.set(row.sid, parseSupplierInfo((await getText(fetcher, `${RAAYONIT_BASE}SupplierVoucherInfo.asp`, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).text))
      } catch { /* a missing detail pane only leaves that row without its notes */ }
    }))
  }
  return infos
}

/**
 * The brand behind one live entry, with the detail panes of just its rows (or its network page). A network takes its own "{Network} - {City}" listing
 * rows (`members`: listing key -> network key), so it is one business with their kosher flags and descriptions. Null when it is suspended or junk.
 */
async function buildBrand(fetcher: typeof fetch, live: LiveDirectory, entry: LiveEntry, indexLogos: Map<string, string>, members: ReadonlyMap<string, string> = new Map()): Promise<RaayonitBrand | null> {
  const rowsOf = (keys: ReadonlySet<string>) => live.rows.filter((r) => !isSuspended(r.title) && keys.has(brandOfRow(r).key))
  if (entry.source === 'network') {
    const network = parseNetworkPage((await getText(fetcher, networkUrl(entry.key))).text, entry.key, indexLogos.get(entry.key) ?? '')
    const memberKeys = new Set([...members].filter(([, net]) => net === entry.key).map(([key]) => key))
    if (!network || memberKeys.size === 0) return network
    const rows = rowsOf(memberKeys)
    return mergeNetworkMembers(network, groupListing(rows, live.sections, await detailPanes(fetcher, rows)).brands)
  }
  const rows = rowsOf(new Set([entry.key]))
  return groupListing(rows, live.sections, await detailPanes(fetcher, rows)).brands.find((b) => b.key === entry.key) ?? null
}

async function claim(db: Firestore, date: string, now: number): Promise<'claimed' | 'already-ran' | 'in-progress'> {
  const ref = db.collection(LOG_COLLECTION).doc(date)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const d = snap.exists ? snap.data() : undefined
    if (d?.status === 'ok' && d.dry !== true) return 'already-ran' as const
    if (d?.status === 'running' && typeof d.claimedAt === 'number' && now - d.claimedAt < LOCK_STALE_MS) return 'in-progress' as const
    tx.set(ref, { status: 'running', claimedAt: now, dry: false })
    return 'claimed' as const
  })
}

export async function runDailySync(db: Firestore, options: DailySyncOptions = {}, deps: DailySyncDeps = {}): Promise<SyncReport> {
  const dry = options.dry === true
  const fetcher = deps.fetcher ?? fetch
  const startedAt = (deps.now?.() ?? new Date())
  const { date } = jerusalemClock(startedAt)
  const logId = syncLogId(startedAt, options.guarded === true)
  const base: SyncReport = { date, logId, status: 'ok', dry, startedAt: startedAt.toISOString(), finishedAt: startedAt.toISOString(), counts: emptyCounts(), added: [], reactivated: [], archived: [] }
  const finish = async (report: SyncReport): Promise<SyncReport> => {
    report.finishedAt = (deps.now?.() ?? new Date()).toISOString()
    if (dry) return report
    try { report.alert = await (deps.notify ?? sendSyncAlert)(report) } catch (err) { console.error('[raayonit-sync] alert failed', err) }
    await db.collection(LOG_COLLECTION).doc(logId).set({ ...JSON.parse(JSON.stringify(report)), claimedAt: null, at: Timestamp.now() })
    return report
  }

  if (!dry && options.guarded) {
    const lock = await claim(db, date, startedAt.getTime())
    if (lock !== 'claimed') return { ...base, status: 'skipped', skipped: lock, finishedAt: new Date().toISOString() }
  }

  try {
    // 0. The print page: the directory's source of truth. Unreadable, not HTML or too short: stop with nothing written.
    let printHtml: string
    try {
      const got = await getText(fetcher, printListUrl())
      if (!/text\/html/i.test(got.contentType)) throw new Error(`unexpected content-type ${got.contentType || '(none)'}`)
      printHtml = got.text
    } catch (err) {
      return finish({ ...base, status: 'aborted_guard', abortReason: `the Raayonit print page could not be read: ${(err as Error).message}` })
    }
    const printList = parsePrintList(printHtml)
    const printIssue = printProblem(printList, printHtml)
    if (printIssue) return finish({ ...base, status: 'aborted_guard', abortReason: printIssue })
    const printed = printIdentitySet(printList)

    // 1. The page, and whether it can be trusted.
    let html: string
    try {
      const got = await getText(fetcher, indexUrl())
      if (!/text\/html/i.test(got.contentType)) throw new Error(`unexpected content-type ${got.contentType || '(none)'}`)
      html = got.text
    } catch (err) {
      return finish({ ...base, status: 'aborted_guard', abortReason: `the Raayonit page could not be read: ${(err as Error).message}` })
    }
    const live = parseLiveDirectory(html)
    const problem = pageProblem(live, html)
    if (problem) return finish({ ...base, status: 'aborted_guard', abortReason: problem, counts: { ...emptyCounts(), rows: live.rows.length, liveBrands: live.entries.length } })

    // 2. The diff. Network pages are known by number only: fetch the name of any that matches no card, then diff again.
    const existing = await readExisting(db)
    const indexLogos = new Map(parseNetworkIndex(html).map((n) => [n.key, n.logoUrl]))
    const activeCards = existing.filter((c) => /^raayonit:[^:]+$/.test(c.sourceKey) && c.sourceKey !== brandSourceKey('general')).length
    const empty = emptyCatalogueProblem(activeCards)
    if (empty) return finish({ ...base, status: 'aborted_guard', abortReason: empty, counts: { ...emptyCounts(), rows: live.rows.length, liveBrands: live.entries.length } })
    let drift: DriftReport | undefined
    try { drift = branchDrift(live, existing) } catch (err) { console.error('[raayonit-sync] branch drift check failed', err) } // never blocks the sync
    // A named brand the print page does not list is not added; a network page is known by number only and is judged once it has a name.
    let entries = live.entries.filter((e) => !e.nameHe || identitiesOf(e.nameHe, e.nameEn).some((i) => printed.has(i)))
    // A network's own "{Network} - {City}" listing rows are its branches, never a business of their own (raayonitNetworkMembers.ts).
    const membersOf = (list: readonly LiveEntry[]) => networkMembership(list, networkRefs(list, existing.filter((c) => !isArchivedCard(c))), live.rows)
    let members = membersOf(entries)
    let diff = diffCatalog(entries, existing, members)
    if (diff.unresolved.length > 0) {
      if (diff.unresolved.length > MAX_ADDITIONS) {
        const keys = diff.unresolved.map((e) => e.key)
        return finish({ ...base, status: 'aborted_guard', abortReason: unknownPagesProblem(keys), unresolved: keys, counts: { ...emptyCounts(), rows: live.rows.length, liveBrands: live.entries.length, existing: activeCards, unchanged: diff.unchanged } })
      }
      const named = new Map<string, LiveEntry>()
      for (const entry of diff.unresolved) {
        try {
          const brand = parseNetworkPage((await getText(fetcher, networkUrl(entry.key))).text, entry.key, indexLogos.get(entry.key) ?? '')
          if (brand) named.set(entry.key, { ...entry, nameHe: brand.nameHe, nameEn: brand.nameEn })
        } catch { /* skipped: it is looked at again tomorrow */ }
      }
      entries = entries.filter((e) => !diff.unresolved.includes(e)).concat([...named.values()])
      members = membersOf(entries)
      diff = diffCatalog(entries, existing, members)
    }
    const active = existing.filter((c) => /^raayonit:[^:]+$/.test(c.sourceKey) && c.sourceKey !== brandSourceKey('general')).length
    const counts = { ...emptyCounts(), rows: live.rows.length, liveBrands: entries.length, existing: active, unchanged: diff.unchanged }
    const tooBig = options.force ? null : changeProblem(diff, active)
    if (tooBig) return finish({ ...base, status: 'aborted_guard', abortReason: tooBig, counts: { ...counts, added: diff.added.length, reactivated: diff.reactivated.length, archived: diff.removed.length } })

    // 2a. A network card whose every branch is another live card's own business (ADAM HOTELS and its four hotels) is a duplicate of them: it is
    // retired (never deleted, never revived) before the print page is read, so it is never hidden one night and revived the next.
    const redundant = redundantNetworkCards(existing)
    if (!dry && redundant.length > 0) {
      const batch = db.batch()
      for (const r of redundant) batch.update(db.collection('offers').doc(r.card.id), { ...redundantRetireFields(r.card, r.coveredBy[0]!, Timestamp.now()), restoredAt: FieldValue.delete(), restoredBy: FieldValue.delete() })
      await batch.commit()
    }
    const retiredIds = new Set(redundant.map((r) => r.card.id))
    diff = { ...diff, removed: diff.removed.filter((c) => !retiredIds.has(c.id)) }

    // 2b. The print page against our cards: categories fixed, a business it no longer lists hidden (and so not recorded again as a removal).
    const plan = planPrintReconcile(await readReconCards(db), printList)
    if (plan.blocked && !options.force) return finish({ ...base, status: 'aborted_guard', abortReason: `print page: ${plan.blocked}`, counts: { ...counts, added: diff.added.length, reactivated: diff.reactivated.length, archived: diff.removed.length } })
    const printReport: NonNullable<SyncReport['print']> = {
      rows: printList.rows.length, sections: printList.sections.length, updated: plan.updates.length, hidden: plan.hide.length, unlisted: plan.unlisted.length,
      hiddenNames: plan.hide.map((h) => h.nameHe), recategorised: plan.updates.filter((u) => u.raayonitCategory || u.category).map((u) => ({ nameHe: u.nameHe, from: u.raayonitCategory?.from ?? u.category?.from, to: u.raayonitCategory?.to ?? u.category!.to })),
    }
    if (!dry) {
      await applyPrintReconcile(db, plan)
      const hidden = new Set(plan.hide.map((h) => h.id))
      diff = { ...diff, removed: diff.removed.filter((c) => !hidden.has(c.id)) }
    }

    // 3. What each new or returning brand is, and how it goes out.
    const bundledLogos = new Map(bundledCatalog().map((b) => [b.key, !!b.logoFile]))
    const kinds = new Map<string, AddedKind>()
    const built: SnapshotBrand[] = []
    const reuse = new Map<string, string>()
    const report: SyncReport = { ...base, counts, print: printReport, ...(drift ? { drift } : {}), redundant: redundant.map((r) => ({ id: r.card.id, key: r.card.sourceKey.replace(/^raayonit:/, ''), nameHe: r.card.brandName, coveredBy: r.coveredBy, retired: !dry })) }
    // 2c. A hotel card with no booking channel yet (written before the channel existed) gets it from its live "הערות" box: only those cards,
    // so a normal night reads no extra pane. Never blocks the run.
    if (!dry && options.hotelChannels !== false) {
      try {
        const readPane = async (row: ListingRow) => (await detailPanes(fetcher, [row])).get(row.sid) ?? null
        const hotels = await backfillHotelChannels(db, { live, members, readPane })
        if (hotels.missing > 0) report.hotelChannels = { written: hotels.written, skipped: hotels.skipped.map((x) => `${x.nameHe}: ${x.reason}`) }
      } catch (err) { console.error('[raayonit-sync] hotel channel backfill failed', err) }
    }
    const liveOthers = existing.filter((c) => !retiredIds.has(c.id))
    const wanted = [...diff.added.map((entry) => ({ entry, card: null as ExistingCard | null })), ...diff.reactivated]
    for (const { entry, card } of wanted) {
      let brand: RaayonitBrand | null = null
      try { brand = (await buildBrand(fetcher, live, entry, indexLogos, members)) } catch (err) { console.error('[raayonit-sync] could not read', entry.key, err) }
      const final = brand ? finalizeCatalog([brand])[0] : undefined
      if (!final) continue
      // A network page that only groups businesses we hold as their own cards is never added or revived as a card of its own.
      const covered = isNetworkKey(final.key) ? coveringCards(final.key, final.branches, liveOthers, undefined, { nameHe: final.nameHe, category: final.category }) : null
      if (covered) { report.redundant!.push({ key: final.key, nameHe: final.nameHe, coveredBy: covered, retired: false }); continue }
      const kind = classifyAdded({ nameHe: final.nameHe, nameEn: final.nameEn, hasLogo: bundledLogos.get(final.key) === true, hasGlossaryName: officialBrandName(final.nameHe, 'en') !== null })
      kinds.set(final.key, kind)
      built.push(final as SnapshotBrand)
      const row = { key: final.key, nameHe: final.nameHe, kind, category: final.category, branchCount: final.branches.length }
      if (card) { report.reactivated.push(row); reuse.set(final.key, card.id) }
      else report.added.push({ ...row, nameEn: final.nameEn })
    }
    report.counts.added = report.added.length
    report.counts.addedKnown = report.added.filter((a) => a.kind === 'known').length
    report.counts.reactivated = report.reactivated.length
    report.counts.pendingReview = [...report.added, ...report.reactivated].filter((a) => a.kind === 'unknown').length
    report.archived = diff.removed.map((c) => ({ id: c.id, nameHe: c.brandName }))
    report.counts.archived = diff.removed.length
    report.counts.redundant = report.redundant!.length
    if (dry) {
      // A preview lists what the real run would settle, against the cards as they stand.
      const preview = planStaleSettle(await readPendingChanges(db), existing, new Set(diff.matched))
      report.settled = preview.map((s) => ({ id: s.id, nameHe: s.nameHe, reason: s.reason }))
      report.counts.settled = preview.length
      return finish(report)
    }

    // 3b. Raayonit lists a business we had archived or retired: it comes back on its own card by itself (a known brand live, an unknown one staged for an
    // admin), with its branches, phones and kosher flags as the live page has them now.
    const revivedKeys = new Set(report.reactivated.map((r) => r.key))
    const revived = built.filter((b) => revivedKeys.has(b.key))
    if (revived.length > 0) {
      const later: (() => Promise<void>)[] = []
      await syncRaayonitCatalog(db, {
        brands: revived, origin: deps.origin ?? 'https://golandly.com', translateBatch: deps.translateBatch, after: (t) => { later.push(t) },
        partial: { decide: (b) => (kinds.get(b.key) === 'known' ? { published: true, pending: false } : { published: false, pending: true }), reuse },
      })
      for (const t of later) await t()
    }

    // 3c. Changes nobody can decide any more (the card is gone or archived, the business is listed again or has a card now, an older duplicate)
    // are closed first, against the cards as they stand after the print page and the revivals, so tonight's record step sees the true state.
    const settlePlan = planStaleSettle(await readPendingChanges(db), await readExisting(db), new Set(diff.matched))
    await applyStaleSettle(db, settlePlan)
    report.settled = settlePlan.map((s) => ({ id: s.id, nameHe: s.nameHe, reason: s.reason }))
    report.counts.settled = settlePlan.length

    // 4. Record the difference; publish nothing. Every change waits in businessChanges for an admin's approval
    // (lib/inventory/ledger/businessChanges.ts), and approval itself needs isRaayonitDisplayEnabled().
    // A restored partner Raayonit lists again no longer needs its protection: a later removal archives it as usual.
    for (let i = 0; i < diff.relisted.length; i += CHUNK) {
      const batch = db.batch()
      for (const card of diff.relisted.slice(i, i + CHUNK)) batch.update(db.collection('offers').doc(card.id), { restoredAt: FieldValue.delete(), restoredBy: FieldValue.delete() })
      await batch.commit()
    }
    const rowsOf = (e: LiveEntry) => live.rows.filter((r) => !isSuspended(r.title) && brandOfRow(r).key === e.key)
    const nextSnapshot = snapshotOf(entries, (e) => methodFingerprint(e, live, rowsOf))
    const snapRef = db.collection(SNAPSHOT_DOC[0]).doc(SNAPSHOT_DOC[1])
    const previous = (await snapRef.get()).data()?.entries as MethodSnapshot | undefined
    // Phones, kosher flags and new branches go straight onto the cards; removals only wait for an admin. A change an admin already reviewed is not recorded again.
    const driftPlan = driftRecords(drift?.brands ?? [], new Map(existing.map((c) => [c.id, new Set(c.reviewedHashes ?? [])])))
    report.counts.autoApplied = await applySafeToCards(db, driftPlan.safe)
    const recorded: RecordedChange[] = [
      ...built.flatMap((b) => {
        const entry = [...diff.added, ...diff.reactivated.map((r) => r.entry)].find((e) => e.key === b.key)
        return entry ? [{ kind: 'added' as const, key: b.key, nameHe: b.nameHe, nameEn: b.nameEn, after: kinds.get(b.key) ?? 'unknown', autoDecided: revivedKeys.has(b.key), payload: { brand: JSON.parse(JSON.stringify(b)), reuseOfferId: reuse.get(b.key) ?? null, known: kinds.get(b.key) === 'known', ...(revivedKeys.has(b.key) ? { revived: true } : {}) } }] : []
      }),
      ...diff.removed.map((c) => ({ kind: 'removed' as const, key: c.sourceKey, nameHe: c.brandName, nameEn: c.nameEn ?? '', payload: { offerId: c.id, sourceKey: c.sourceKey } })),
      ...driftPlan.records,
      ...methodChanges(previous ?? null, nextSnapshot).map((m) => ({ kind: 'method_changed' as const, key: m.key, nameHe: m.nameHe, before: m.before, after: m.after, payload: { changes: [methodStructured(m)] } })),
    ]
    const result = await recordBusinessChanges(db, date, recorded, Timestamp.now(), 'raayonit', options.source ?? (options.guarded ? 'nightly' : 'manual'))
    report.counts.changesRecorded = result.created
    report.counts.suppressed = result.suppressed.length
    // Only what is new this run is reported: names already waiting for review (or identical updates) are not announced again.
    report.added = report.added.filter((a) => result.fresh.some((f) => f.kind === 'added' && f.key === a.key))
    report.archived = report.archived.filter((a) => result.fresh.some((f) => f.kind === 'removed' && (f.payload as { offerId?: string } | null)?.offerId === a.id))
    // A redemption-method change is an update too: the email shows it in the same table.
    report.counts.needsApproval = result.fresh.filter((f) => f.kind === 'branches_removed' || f.kind === 'removed' || f.kind === 'added').length
    report.updated = result.fresh.filter((f) => f.kind === 'updated' || f.kind === 'method_changed' || f.kind === 'branches_removed').map((f) => ({
      key: f.key, nameHe: f.nameHe, summary: f.kind === 'method_changed' ? 'redemption method' : f.after ?? '', details: ((f.payload as { details?: string[] } | null)?.details) ?? [],
      changes: parseStructuredChanges((f.payload as { changes?: unknown } | null)?.changes),
    }))
    report.counts.updated = report.updated.length
    await snapRef.set({ entries: nextSnapshot, updatedAt: Timestamp.now() })
    return finish(report)
  } catch (err) {
    console.error('[raayonit-sync] failed', err)
    return finish({ ...base, status: 'error', abortReason: (err as Error).message })
  }
}
