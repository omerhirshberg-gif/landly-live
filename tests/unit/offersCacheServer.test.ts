import { beforeEach, describe, expect, it, vi } from 'vitest'

// The server's catalogue read: pages by document id up to a ceiling, one recompute at a time, the last good list on failure.
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => ({}) }))

import { OFFERS_CEILING, OFFERS_PAGE_SIZE, readOfferDocsPaged } from '@/lib/firebase/offerPages.server'

type FakeDoc = { id: string; data: () => Record<string, unknown> }
const mkDocs = (n: number, published = (i: number) => true): FakeDoc[] =>
  Array.from({ length: n }, (_, i) => ({ id: `o${String(i).padStart(5, '0')}`, data: () => ({ published: published(i) }) }))

// A collection of `all` docs read by orderBy(documentId).limit(n).startAfter(cursor).
function fakeDb(all: FakeDoc[]) {
  const pages: { limit: number; after: string | null }[] = []
  const db = {
    collection: () => ({
      orderBy: () => ({
        limit: (n: number) => {
          let after: string | null = null
          const q = {
            startAfter: (cursor: FakeDoc) => { after = cursor.id; return q },
            get: async () => {
              pages.push({ limit: n, after })
              const start = after === null ? 0 : all.findIndex((d) => d.id === after) + 1
              const docs = all.slice(start, start + n)
              return { size: docs.length, docs }
            },
          }
          return q
        },
      }),
    }),
  }
  return { db: db as never, pages }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('readOfferDocsPaged', () => {
  it('reads past 500 documents by cursor instead of silently stopping there', async () => {
    const { db, pages } = fakeDb(mkDocs(1234))
    const read = await readOfferDocsPaged(db)
    expect(read.docs).toHaveLength(1234)
    expect(read.truncated).toBe(false)
    // Every page continues exactly after the previous one: no gap, no overlap.
    expect(pages.map((p) => p.limit)).toEqual([OFFERS_PAGE_SIZE, OFFERS_PAGE_SIZE, OFFERS_PAGE_SIZE])
    expect(pages.map((p) => p.after)).toEqual([null, 'o00499', 'o00999'])
    expect(new Set(read.docs.map((d) => d.id)).size).toBe(1234)
  })

  it('leaves out unpublished documents but a missing published field counts as published', async () => {
    const docs: FakeDoc[] = [
      { id: 'a', data: () => ({ published: false }) },
      { id: 'b', data: () => ({ published: true }) },
      { id: 'c', data: () => ({}) },
    ]
    const { db } = fakeDb(docs)
    const read = await readOfferDocsPaged(db)
    expect(read.docs.map((d) => d.id)).toEqual(['b', 'c'])
    expect(read.scanned).toBe(3)
  })

  it('stops at the ceiling, says so loudly, and never reads past it', async () => {
    const { db, pages } = fakeDb(mkDocs(OFFERS_CEILING + 700))
    const read = await readOfferDocsPaged(db)
    expect(read.scanned).toBe(OFFERS_CEILING)
    expect(read.truncated).toBe(true)
    expect(pages.reduce((sum, p) => sum + p.limit, 0)).toBe(OFFERS_CEILING)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('read ceiling'))
  })

  it('warns once the collection passes 80% of the ceiling, before anything is lost', async () => {
    const { db } = fakeDb(mkDocs(Math.floor(OFFERS_CEILING * 0.8) + 5))
    const read = await readOfferDocsPaged(db)
    expect(read.truncated).toBe(false)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('80%'))
    const quiet = fakeDb(mkDocs(300))
    ;(console.warn as ReturnType<typeof vi.fn>).mockClear()
    await readOfferDocsPaged(quiet.db)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('an exact multiple of the page size ends cleanly with an empty last page', async () => {
    const { db, pages } = fakeDb(mkDocs(OFFERS_PAGE_SIZE * 2))
    expect((await readOfferDocsPaged(db)).docs).toHaveLength(OFFERS_PAGE_SIZE * 2)
    expect(pages).toHaveLength(3)
  })
})

describe('recomputePublicOffers (single-flight and stale-if-error)', () => {
  const wire = (id: string) => ({ id }) as never

  async function load() {
    vi.resetModules()
    return import('@/lib/firebase/offersCache.server')
  }

  it('shares one recompute between concurrent callers', async () => {
    const { recomputePublicOffers } = await load()
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const read = vi.fn(async () => { await gate; return [wire('a')] })
    const calls = Array.from({ length: 25 }, () => recomputePublicOffers(read))
    release()
    const results = await Promise.all(calls)
    expect(read).toHaveBeenCalledTimes(1)
    expect(results.every((r) => r === results[0])).toBe(true)
  })

  it('starts a new recompute once the previous one has finished', async () => {
    const { recomputePublicOffers } = await load()
    const read = vi.fn(async () => [wire('a')])
    await recomputePublicOffers(read)
    await recomputePublicOffers(read)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('serves the last good catalogue when a later recompute fails', async () => {
    const { recomputePublicOffers } = await load()
    expect(await recomputePublicOffers(async () => [wire('a'), wire('b')])).toHaveLength(2)
    const failing = vi.fn(async () => { throw new Error('UNAVAILABLE') })
    expect(await recomputePublicOffers(failing)).toEqual([wire('a'), wire('b')])
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('last good'), 'UNAVAILABLE')
    // A later success replaces it.
    expect(await recomputePublicOffers(async () => [wire('c')])).toEqual([wire('c')])
  })

  it('with no earlier copy the error surfaces, so the route answers 503 as before', async () => {
    const { recomputePublicOffers } = await load()
    await expect(recomputePublicOffers(async () => { throw new Error('UNAVAILABLE') })).rejects.toThrow('UNAVAILABLE')
    // ...and the failed flight is not left stuck.
    expect(await recomputePublicOffers(async () => [wire('z')])).toEqual([wire('z')])
  })
})
