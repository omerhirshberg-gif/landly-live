// Raayonit's two kashrut levels, "כשר" and the stricter "כשר למהדרין", from the listing to the card and the branch tag. Pure, no imports:
// the inventory code, the web app and the native app (landly-mobile, through @shared) all read it.
//
// Stored shape (backward compatible): a branch keeps `kosher: boolean` and, when it is kosher, `kosherLevel: 'kosher' | 'mehadrin'`. A kosher
// branch written before levels existed has no `kosherLevel` and reads as plain kosher. A card keeps `kosherBranchCount` as the total of both
// levels (what older app builds show) and adds `mehadrinBranchCount`.

export type KosherLevel = 'kosher' | 'mehadrin'

export const KOSHER_SUFFIX = ' · כשר'
export const MEHADRIN_SUFFIX = ' · כשר למהדרין'

const RANK: Record<KosherLevel, number> = { kosher: 1, mehadrin: 2 }
const rank = (l: KosherLevel | null | undefined) => (l ? RANK[l] : 0)

/** A branch's level: null when it is not kosher. */
export function kosherLevelOf(b: { kosher?: unknown; kosherLevel?: unknown } | null | undefined): KosherLevel | null {
  if (!b || b.kosher !== true) return null
  return b.kosherLevel === 'mehadrin' ? 'mehadrin' : 'kosher'
}

/** The stricter of two levels (mehadrin over kosher over none). */
export function stricterLevel(a: KosherLevel | null | undefined, b: KosherLevel | null | undefined): KosherLevel | null {
  return (rank(b) > rank(a) ? b : a) ?? null
}

/** The fields a stored branch carries for a level: `kosher` always, `kosherLevel` only when it is kosher. */
export function kosherFields(level: KosherLevel | null): { kosher: boolean; kosherLevel?: KosherLevel } {
  return level ? { kosher: true, kosherLevel: level } : { kosher: false }
}

/**
 * `target` with `other`'s kosher fields when `other` is stricter, else `target` itself (the same object). Used wherever two copies of one
 * branch are merged, so the stricter level always survives, in either order.
 */
export function withStricterKosher<T extends { kosher?: boolean; kosherLevel?: KosherLevel }>(target: T, other: { kosher?: unknown; kosherLevel?: unknown }): T {
  if (rank(kosherLevelOf(other)) <= rank(kosherLevelOf(target))) return target
  return { ...target, kosher: true, ...(other.kosherLevel === 'mehadrin' || other.kosherLevel === 'kosher' ? { kosherLevel: other.kosherLevel } : {}) }
}

/** A branch's level as the drift check records it: `'false'`, `'true'` (kosher) or `'mehadrin'`. Older records only hold `'true'`/`'false'`. */
export const kosherState = (b: { kosher?: unknown; kosherLevel?: unknown }): 'false' | 'true' | 'mehadrin' => {
  const l = kosherLevelOf(b)
  return l === 'mehadrin' ? 'mehadrin' : l ? 'true' : 'false'
}
export const levelOfState = (s: string): KosherLevel | null => (s === 'mehadrin' ? 'mehadrin' : s === 'true' ? 'kosher' : null)

/** The tail a `participatingChains` entry carries for its level. */
export const kosherSuffix = (level: KosherLevel | null): string => (level === 'mehadrin' ? MEHADRIN_SUFFIX : level ? KOSHER_SUFFIX : '')
/** The level a `participatingChains` entry's tail names, and the entry without it. */
export function splitKosherSuffix(entry: string): { base: string; level: KosherLevel | null } {
  if (entry.endsWith(MEHADRIN_SUFFIX)) return { base: entry.slice(0, -MEHADRIN_SUFFIX.length), level: 'mehadrin' }
  if (entry.endsWith(KOSHER_SUFFIX)) return { base: entry.slice(0, -KOSHER_SUFFIX.length), level: 'kosher' }
  return { base: entry, level: null }
}

/** Kosher branches (both levels) and the mehadrin ones among them. */
export function kosherCounts(branches: readonly { kosher?: unknown; kosherLevel?: unknown }[]): { kosherBranchCount: number; mehadrinBranchCount: number } {
  let kosherBranchCount = 0
  let mehadrinBranchCount = 0
  for (const b of branches) {
    const l = kosherLevelOf(b)
    if (l) kosherBranchCount++
    if (l === 'mehadrin') mehadrinBranchCount++
  }
  return { kosherBranchCount, mehadrinBranchCount }
}

/**
 * An offer's kashrut at a glance, from its counts: T branches, K of them kosher (both levels), M of those "כשר למהדרין".
 *   mehadrin       every branch is mehadrin                  "Kosher Mehadrin · in all 48 branches"
 *   kosher         every branch is kosher, none mehadrin     "Kosher · in all 9 branches"
 *   kosher_mixed   every branch is kosher, some mehadrin     "Kosher · in all 25 branches" + "13 of them Kosher Mehadrin"
 *   partial        only some branches are kosher             "Kosher in 4 of 7 branches" (+ the mehadrin line when there are any)
 * Null when no branch is kosher. The total is never below the kosher count (a card stored before the branch list was complete).
 */
export type KashrutTier = 'mehadrin' | 'kosher' | 'kosher_mixed' | 'partial'
export interface KashrutSummary { tier: KashrutTier; kosher: number; mehadrin: number; total: number }

export function kashrutSummary(offer: { kosherBranchCount?: number; mehadrinBranchCount?: number; branches?: readonly unknown[] }): KashrutSummary | null {
  const kosher = Math.max(0, Math.floor(offer.kosherBranchCount ?? 0))
  if (kosher === 0) return null
  const mehadrin = Math.min(Math.max(0, Math.floor(offer.mehadrinBranchCount ?? 0)), kosher)
  const total = Math.max(offer.branches?.length ?? 0, kosher)
  const tier: KashrutTier = mehadrin === total ? 'mehadrin' : kosher === total ? (mehadrin === 0 ? 'kosher' : 'kosher_mixed') : 'partial'
  return { tier, kosher, mehadrin, total }
}

/** The directory's kashrut filter: everything, any kosher branch (mehadrin and partial chains included), or any mehadrin branch. */
export type KashrutFilter = 'all' | 'kosher' | 'mehadrin'
export const KASHRUT_FILTERS: readonly KashrutFilter[] = ['all', 'kosher', 'mehadrin']
export const isKashrutFilter = (v: unknown): v is KashrutFilter => v === 'all' || v === 'kosher' || v === 'mehadrin'

export function matchesKashrut(offer: { kosherBranchCount?: number; mehadrinBranchCount?: number; branches?: readonly unknown[] }, filter: KashrutFilter): boolean {
  if (filter === 'all') return true
  const s = kashrutSummary(offer)
  return !!s && (filter === 'kosher' || s.mehadrin > 0)
}

type KashrutSubject = { kosherBranchCount?: number; mehadrinBranchCount?: number; branches?: readonly unknown[] }
/** Whether a list has a kosher venue at all. The Kashrut filter is offered only then: a hotels or spa list has nothing it could narrow. */
export const hasKashrut = (offers: readonly KashrutSubject[]): boolean => offers.some((o) => kashrutSummary(o) !== null)
/** The Kashrut filter a list really applies: 'all' where it has no kosher venue, so a pick made on another list never empties this one. */
export const kashrutIn = (offers: readonly KashrutSubject[], filter: KashrutFilter): KashrutFilter => (filter === 'all' || hasKashrut(offers) ? filter : 'all')
/** The category ids (and 'all', the whole directory) whose lists have a kosher venue: where the Filter offers Kashrut. */
export function kashrutScopes<K extends string>(groups: readonly { id: K; offers: readonly KashrutSubject[] }[]): Set<K | 'all'> {
  const out = new Set<K | 'all'>()
  for (const g of groups) if (hasKashrut(g.offers)) out.add(g.id).add('all')
  return out
}
/** Whether Kashrut is offered for a pick: one category, several (a deep-link scope), or the whole directory ('all'). */
export const kashrutOffered = <K extends string>(scopes: ReadonlySet<K | 'all'>, ids: readonly (K | 'all')[]): boolean => ids.some((id) => scopes.has(id))

/** A sentence as text and numbers, so each platform isolates the numbers left-to-right (web `<bdi dir="ltr">`, native an LTR isolate). */
export type KashrutPart = { text: string } | { num: number }
export interface KashrutText { key: KashrutTextKey | 'count'; parts: KashrutPart[] }
export type KashrutTextKey = 'branch_kosher' | 'branch_kosher_mehadrin' | 'card_kosher_mehadrin' | 'card_kosher_some_mehadrin' | 'kosher_in_all' | 'kosher_in_of' | 'kosher_of_total' | 'kosher_count_many' | 'kosher_count_one' | 'card_kosher_partial' | 'card_kosher_mixed' | 'card_mehadrin_partial'

/** `"Kosher in {kosher} of {total}"` with its numbers as parts. */
export function fillKashrut(template: string, vars: Record<string, number>): KashrutPart[] {
  return template.split(/(\{[a-z]+\})/).filter(Boolean).map((piece) => {
    const name = /^\{([a-z]+)\}$/.exec(piece)?.[1]
    return name !== undefined && name in vars ? { num: vars[name]! } : { text: piece }
  })
}

/**
 * The offer header's one kashrut row: levels in bold (the stricter first), each with an optional count after it, then an optional muted tail,
 * all joined by " · " on one wrapping line (no second, indented line).
 *   mehadrin       Kosher Mehadrin · in all 48 branches             (one branch: Kosher Mehadrin)
 *   kosher         Kosher · in all 9 branches                       (one branch: Kosher)
 *   kosher_mixed   Kosher Mehadrin (7 branches) · Kosher (1 branch)
 *   partial        Kosher · in 4 of 7 branches                      (no mehadrin)
 *                  Kosher Mehadrin (13) · Kosher (12) · of 30 branches
 */
export interface KashrutRow { items: { label: KashrutText; count: KashrutText | null }[]; tail: KashrutText | null }

export function kashrutHeaderRow(s: KashrutSummary, t: (key: KashrutTextKey) => string): KashrutRow {
  const text = (key: KashrutTextKey, vars: Record<string, number> = {}): KashrutText => ({ key, parts: fillKashrut(t(key), vars) })
  const branches = (n: number) => (n === 1 ? text('kosher_count_one') : text('kosher_count_many', { count: n }))
  const bare = (n: number): KashrutText => ({ key: 'count', parts: [{ text: '(' }, { num: n }, { text: ')' }] })
  const mehadrin = text('branch_kosher_mehadrin')
  const kosher = text('branch_kosher')
  const plainKosher = s.kosher - s.mehadrin
  switch (s.tier) {
    case 'mehadrin': return { items: [{ label: mehadrin, count: null }], tail: s.total > 1 ? text('kosher_in_all', { count: s.total }) : null }
    case 'kosher': return { items: [{ label: kosher, count: null }], tail: s.total > 1 ? text('kosher_in_all', { count: s.total }) : null }
    case 'kosher_mixed': return { items: [{ label: mehadrin, count: branches(s.mehadrin) }, { label: kosher, count: branches(plainKosher) }], tail: null }
    case 'partial':
      if (s.mehadrin === 0) return { items: [{ label: kosher, count: null }], tail: text('kosher_in_of', { kosher: s.kosher, total: s.total }) }
      return {
        items: [{ label: mehadrin, count: bare(s.mehadrin) }, ...(plainKosher > 0 ? [{ label: kosher, count: bare(plainKosher) }] : [])],
        tail: text('kosher_of_total', { total: s.total }),
      }
  }
}

/**
 * Whether the header's kashrut line is one word-sized label ("Kosher", "Kosher Mehadrin"): only then does it share one row with "Accepts Raayonit
 * Card" on a phone. A longer one ("Kosher · in 1 of 2 branches", mixed counts) takes its own centred line there, so no divider is left hanging.
 */
export function kashrutIsShort(offer: KashrutSubject): boolean {
  const s = kashrutSummary(offer)
  return !!s && (s.tier === 'mehadrin' || s.tier === 'kosher') && s.total <= 1
}

/** The row as plain text (a screen reader's label). */
export function kashrutRowText(row: KashrutRow): string {
  const plain = (x: KashrutText) => x.parts.map((p) => ('num' in p ? String(p.num) : p.text)).join('')
  return [...row.items.map((i) => (i.count ? `${plain(i.label)} ${plain(i.count)}` : plain(i.label))), ...(row.tail ? [plain(row.tail)] : [])].join(' · ')
}

/**
 * A business card's one kashrut line, naming mehadrin whenever the chain has any (so a card the Kosher Mehadrin filter keeps says why):
 * "Kosher Mehadrin", "Kosher", "Kosher · 7 Mehadrin" (every branch kosher, some mehadrin), "Kosher in 4 of 7", "Kosher Mehadrin in 13 of 42".
 */
export function kashrutCardLine(s: KashrutSummary, t: (key: KashrutTextKey) => string): KashrutText {
  const text = (key: KashrutTextKey, vars: Record<string, number> = {}): KashrutText => ({ key, parts: fillKashrut(t(key), vars) })
  switch (s.tier) {
    case 'mehadrin': return text('card_kosher_mehadrin')
    case 'kosher': return text('branch_kosher')
    // A card says only the levels, never a branch count ("Kosher · Mehadrin", not "Kosher Mehadrin in 13 of 42"): the count would be cut
    // off on a narrow card, and the offer page spells out the breakdown (kashrutHeaderRow).
    case 'kosher_mixed': return text('card_kosher_some_mehadrin')
    case 'partial': return s.mehadrin === 0 ? text('branch_kosher') : s.mehadrin === s.kosher ? text('card_kosher_mehadrin') : text('card_kosher_some_mehadrin')
  }
}
