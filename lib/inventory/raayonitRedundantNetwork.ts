// A Raayonit network page (a numeric NetworkNum such as ADAM HOTELS, 259) that only groups businesses we already hold as their own cards adds
// nothing but a second card for the same hotels: the same branch twice in Find Business and on the map, and a card the print page never names
// (it prints the hotels), so it was hidden one night and revived the next. Such a network card is REDUNDANT:
//   - the nightly sync retires an existing one (never deleted: vouchers sold on it keep working) and never revives it;
//   - a network brand built for an addition or a revival is not recorded or created.
// The rule is about content, never a fixed number: a network is redundant only while EVERY one of its branches is another live card's own
// business (same business name by the shared identity rule, and the same address when both have one). A network with any branch of its own
// (a chain whose branches are just its own name at malls) is never redundant. Two more guards keep a network that IS a business of its own:
//   - a card of another kind never covers a branch (SORA SPA's branches sit in hotels we hold as cards, but a spa is not the hotel it is in);
//   - the network's own city listing ("SORA SPA - תל אביב") never covers it: that card is the duplicate, not the network.
// Pure: the sync, the cleanup script and the tests share it.
import { branchKey } from './raayonitBranchDrift'
import { brandIdentities } from './raayonitIdentity'
import { isArchivedCard, type ExistingCard } from './raayonitLiveDiff'
import { isOwnName } from './raayonitNetworkNames'

export const REDUNDANT_NETWORK_REASON = 'redundant network card: its businesses have their own cards'

const keyOf = (sourceKey: string) => sourceKey.replace(/^raayonit:/, '')
export const isNetworkKey = (key: string): boolean => /^\d+$/.test(keyOf(key))
const isLiveCard = (c: ExistingCard) => /^raayonit:[^:]+$/.test(c.sourceKey) && c.sourceKey !== 'raayonit:general' && !isArchivedCard(c) && c.published

interface BranchLike { name?: string; address?: string }
/** What is known about the network itself: its name (to recognise its own city listing) and its category. */
export interface NetworkFacts { nameHe?: string; category?: string }

/** For each branch of a network, the id of the other live card that IS that business; null when the network is not redundant. */
export function coveringCards(networkKey: string, branches: readonly BranchLike[], cards: readonly ExistingCard[], selfId?: string, network: NetworkFacts = {}): string[] | null {
  if (!isNetworkKey(networkKey) || branches.length === 0) return null
  const others = cards.filter((c) => c.id !== selfId && isLiveCard(c) && !isNetworkKey(c.sourceKey)
    && !(network.category && c.category && network.category !== c.category)
    && !(network.nameHe && isOwnName(c.brandName, network.nameHe, c.branches?.[0]?.address ?? '')))
  const covers: string[] = []
  for (const b of branches) {
    const names = new Set(brandIdentities(b.name ?? ''))
    const addr = branchKey({ address: b.address ?? '' })
    const hit = others.find((c) => brandIdentities(c.brandName, c.nameEn).some((i) => names.has(i))
      && (!addr || !c.branches?.length || c.branches.some((cb) => branchKey({ address: cb.address ?? '', name: cb.name ?? '' }) === addr)))
    if (!hit) return null
    covers.push(hit.id)
  }
  return covers
}

/** The live network cards that are redundant now, each with the card that covers its first branch (written as supersededBy). */
export function redundantNetworkCards(cards: readonly ExistingCard[]): { card: ExistingCard; coveredBy: string[] }[] {
  return cards.filter((c) => isLiveCard(c) && isNetworkKey(c.sourceKey)).flatMap((c) => {
    const covered = coveringCards(c.sourceKey, c.branches ?? [], cards, c.id, { nameHe: c.brandName, category: c.category })
    return covered ? [{ card: c, coveredBy: covered }] : []
  })
}

/** What retiring a redundant network card writes: off the site, its key freed, marked replaced so nothing ever revives or republishes it. */
export function redundantRetireFields(card: Pick<ExistingCard, 'id' | 'sourceKey'>, coveredBy: string, now: unknown) {
  return {
    published: false, raayonitSyncPending: false, sourceKey: `retired:${card.id}`, archivedSourceKey: card.sourceKey, supersededBy: coveredBy,
    retiredAt: now, retiredReason: REDUNDANT_NETWORK_REASON,
  }
}
