import 'server-only'
import { FieldPath, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore'

// The one bounded way the server reads the `offers` collection for anything a visitor sees (the cached public list, the home page,
// the sitemap). A single `limit(n)` with no order silently drops whatever lies past n, and retired cards (kept for order history)
// count toward it, so the list is read in pages by document id up to a hard ceiling and a warning is logged well before it is hit.
// Unpublished documents are filtered here (a missing `published` field means published), so every reader agrees on what is public.
export const OFFERS_PAGE_SIZE = 500
export const OFFERS_CEILING = 2000
export const OFFERS_WARN_AT = Math.floor(OFFERS_CEILING * 0.8)

export interface OfferPageRead {
  docs: QueryDocumentSnapshot[]
  /** Every document scanned, published or not: what counts toward the ceiling. */
  scanned: number
  /** True when the ceiling stopped the read before the collection ended. */
  truncated: boolean
}

export async function readOfferDocsPaged(db: Firestore, { pageSize = OFFERS_PAGE_SIZE, ceiling = OFFERS_CEILING }: { pageSize?: number; ceiling?: number } = {}): Promise<OfferPageRead> {
  const warnAt = Math.floor(ceiling * 0.8)
  const published: QueryDocumentSnapshot[] = []
  let scanned = 0
  let cursor: QueryDocumentSnapshot | null = null
  let truncated = false
  for (;;) {
    const room = ceiling - scanned
    if (room <= 0) { truncated = true; break }
    let query = db.collection('offers').orderBy(FieldPath.documentId()).limit(Math.min(pageSize, room))
    if (cursor) query = query.startAfter(cursor)
    const snap = await query.get()
    scanned += snap.size
    for (const doc of snap.docs) if (doc.data().published !== false) published.push(doc)
    if (snap.size < Math.min(pageSize, room)) break
    cursor = snap.docs[snap.docs.length - 1]!
  }
  if (truncated) console.error(`[offers] the catalogue reached its ${ceiling}-document read ceiling; offers past it are not listed. Raise OFFERS_CEILING or archive retired cards.`)
  else if (scanned >= warnAt) console.warn(`[offers] the catalogue holds ${scanned} documents, past 80% of the ${ceiling}-document read ceiling.`)
  return { docs: published, scanned, truncated }
}
