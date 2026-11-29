import { beforeEach, describe, expect, it, vi } from 'vitest'

// GET /api/admin/users: the active-pass tally is read in pages and is bounded, never one unbounded scan.
const mocks = vi.hoisted(() => ({
  vouchers: [] as { id: string; userId: string }[],
  pages: [] as { limit: number; after: string | null }[],
}))
vi.mock('@/lib/admin/adminAuth', () => ({ requireAdminAuth: () => null }))
vi.mock('@/lib/firebase/admin', () => ({
  getAdminAuth: () => ({ getUsers: async () => ({ users: [] }) }),
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        const users = { select: () => users, limit: () => users, count: () => ({ get: async () => ({ data: () => ({ count: 1 }) }) }), where: () => users, get: async () => ({ size: 1, docs: [{ id: 'u1', data: () => ({}), get: () => undefined }] }) }
        return users
      }
      const q = {
        where: () => q, select: () => q, orderBy: () => q,
        limit: (n: number) => {
          let after: string | null = null
          const page = {
            startAfter: (doc: { id: string }) => { after = doc.id; return page },
            get: async () => {
              mocks.pages.push({ limit: n, after })
              const start = after === null ? 0 : mocks.vouchers.findIndex((v) => v.id === after) + 1
              const docs = mocks.vouchers.slice(start, start + n).map((v) => ({ id: v.id, get: (f: string) => (f === 'userId' ? v.userId : undefined) }))
              return { size: docs.length, docs }
            },
          }
          return page
        },
      }
      return q
    },
  }),
}))

beforeEach(() => {
  vi.resetModules()
  mocks.vouchers = []
  mocks.pages = []
})

const get = async () => {
  const { GET } = await import('@/app/api/admin/users/route')
  return (await GET(new Request('https://x.test/api/admin/users?fresh=1'))).json()
}

describe('active passes in the admin users list', () => {
  it('reads them in pages of 5,000 and tallies every one', async () => {
    mocks.vouchers = Array.from({ length: 12_000 }, (_, i) => ({ id: `v${String(i).padStart(6, '0')}`, userId: i % 2 === 0 ? 'u1' : 'u2' }))
    const body = await get()
    expect(body.passesTruncated).toBeUndefined()
    expect(mocks.pages.map((p) => p.limit)).toEqual([5000, 5000, 5000])
    expect(mocks.pages[1]!.after).toBe('v004999')
    expect(body.users[0].activePasses).toBe(6000)
  })

  it('stops at 50,000 documents and says the tallies are a lower bound', async () => {
    mocks.vouchers = Array.from({ length: 60_000 }, (_, i) => ({ id: `v${String(i).padStart(6, '0')}`, userId: 'u1' }))
    const body = await get()
    expect(body.passesTruncated).toBe(true)
    expect(mocks.pages.reduce((sum, p) => sum + p.limit, 0)).toBe(50_000)
    expect(body.users[0].activePasses).toBe(50_000)
  })
})
