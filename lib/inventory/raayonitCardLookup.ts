import 'server-only'
// Finds the Raayonit card a businessChanges row is about, in THIS project (getAdminDb(): DEV or PROD). A row recorded or mirrored on the other
// environment may carry that environment's offer id, or point at a card that was archived or deleted since, so the id alone is not enough:
//   1. offers/{offerId} (or reuseOfferId), when it exists and is a Raayonit card;
//   2. the canonical key: the row's sourceKey, else raayonit:{key}, live or archived (findCard);
//   3. the brand name, normalised, ONLY when exactly one Raayonit card has it.
// Nothing found (or two cards with the same name) is "card missing": the caller settles the row without touching any card. Read-only.
import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore'
import { canonicalBrandNameHe } from './raayonitSanitize'

type Data = Record<string, unknown>

export const isRaayonitCard = (d: DocumentSnapshot) => d.exists && d.data()!.fulfillmentType === 'raayonit_pool'

/** The card with this canonical key: live under it, else archived from it. */
export async function findCard(db: Firestore, key: string): Promise<DocumentSnapshot | null> {
  for (const field of ['sourceKey', 'archivedSourceKey']) {
    const snap = await db.collection('offers').where(field, '==', key).get()
    const hit = snap.docs.find(isRaayonitCard)
    if (hit) return hit
  }
  return null
}

/** A brand name compared loosely: case, quotes (״ " ׳ '), dashes, punctuation and spacing do not count. */
export function normalizeBrandName(value: unknown): string {
  if (typeof value !== 'string') return ''
  // The same stored name the sync's matching rule uses (raayonitIdentity.ts): Raayonit's plain "אווזי" is the card "אווזי תל אביב".
  return canonicalBrandNameHe(value).normalize('NFKC').toLowerCase().replace(/[׳״"'`’‘“”]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** The canonical key a change row names: its stored sourceKey, else the brand key. */
export function changeSourceKey(change: Data): string | null {
  const payload = (change.payload && typeof change.payload === 'object' ? change.payload : {}) as Data
  const stored = typeof payload.sourceKey === 'string' ? payload.sourceKey : ''
  if (/^raayonit:[^:]+$/.test(stored)) return stored
  const key = typeof change.key === 'string' ? change.key : ''
  if (!key) return null
  return key.startsWith('raayonit:') ? key : `raayonit:${key}`
}

export type CardMatch = 'id' | 'sourceKey' | 'name'

export interface ResolvedCard { card: DocumentSnapshot; ref: DocumentReference; id: string; by: CardMatch }

/** The change's card in this project, and how it was found; null when there is none or the name is ambiguous. */
export async function resolveChangeCard(db: Firestore, change: Data): Promise<ResolvedCard | null> {
  const payload = (change.payload && typeof change.payload === 'object' ? change.payload : {}) as Data
  for (const field of ['offerId', 'reuseOfferId']) {
    const id = payload[field]
    if (typeof id !== 'string' || !id || id.includes('/')) continue
    const ref = db.collection('offers').doc(id)
    const snap = await ref.get()
    if (isRaayonitCard(snap)) return { card: snap, ref, id, by: 'id' }
  }
  const key = changeSourceKey(change)
  if (key) {
    const card = await findCard(db, key)
    if (card) return { card, ref: db.collection('offers').doc(card.id), id: card.id, by: 'sourceKey' }
  }
  const names = new Set([change.nameHe, change.nameEn].map(normalizeBrandName).filter(Boolean))
  if (names.size === 0) return null
  const cards = await db.collection('offers').where('fulfillmentType', '==', 'raayonit_pool').get()
  const hits = cards.docs.filter((d) => [d.data().brandName, d.data().title].some((n) => names.has(normalizeBrandName(n))))
  return hits.length === 1 ? { card: hits[0]!, ref: db.collection('offers').doc(hits[0]!.id), id: hits[0]!.id, by: 'name' } : null
}
