import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveAudience, dedupeRecipients, eligibleLeads, eligibleUsers, emailHash, isDeliverableEmail, parseAudienceFilter, type AudienceFilter } from '@/lib/newsletter/audience.server'

const h = vi.hoisted(() => ({
  profiles: [] as { id: string; data: Record<string, unknown> }[],
  authUsers: [] as { uid: string; email?: string; emailVerified: boolean }[],
  authFails: false,
}))
vi.mock('@/lib/firebase/admin', () => {
  const query = (rows: typeof h.profiles) => { const q: Record<string, unknown> = { where: () => q, select: () => q, get: async () => ({ docs: rows.map((p) => ({ id: p.id, data: () => p.data, get: (k: string) => p.data[k] })) }) }; return q }
  return {
    getAdminDb: () => ({ collection: (name: string) => query(name === 'users' ? h.profiles : []) }),
    getAdminAuth: () => ({
      getUsers: async (ids: { uid: string }[]) => {
        if (h.authFails) throw new Error('auth down')
        return { users: h.authUsers.filter((u) => ids.some((i) => i.uid === u.uid)) }
      },
    }),
  }
})

const ALL: AudienceFilter = { kind: 'all', segment: 'all', lang: 'all' }

describe('newsletter audience', () => {
  it('only members who opted in, did not unsubscribe and have a valid email', () => {
    const users = eligibleUsers(
      [
        { email: 'A@x.co', marketingOptIn: true, emailVerified: true, firstName: ' Dana ', preferredLanguage: 'he' },
        { email: 'b@x.co', marketingOptIn: false },
        { email: 'c@x.co', marketingOptIn: true, emailVerified: true, unsubscribed: true },
        { email: 'not-an-email', marketingOptIn: true, emailVerified: true },
        { marketingOptIn: true, emailVerified: true },
        { email: 'd@x.co', marketingOptIn: 'true', emailVerified: true },
      ],
      ALL
    )
    expect(users).toEqual([{ email: 'a@x.co', firstName: 'Dana', lastName: '', segment: '', lang: 'he', source: 'user' }])
  })

  it('filters members by type (legacy values included) and language', () => {
    const docs = [
      { email: 'a@x.co', marketingOptIn: true, emailVerified: true, customerType: 'new_immigrant', preferredLanguage: 'en' },
      { email: 'b@x.co', marketingOptIn: true, emailVerified: true, customerType: 'student', preferredLanguage: 'en' },
      { email: 'c@x.co', marketingOptIn: true, emailVerified: true, customerType: 'new_oleh', preferredLanguage: 'he' },
    ]
    expect(eligibleUsers(docs, { kind: 'users', segment: 'new_oleh', lang: 'all' }).map((r) => r.email)).toEqual(['a@x.co', 'c@x.co'])
    expect(eligibleUsers(docs, { kind: 'users', segment: 'new_oleh', lang: 'he' }).map((r) => r.email)).toEqual(['c@x.co'])
  })

  it('leads: skips unsubscribed, opted-out and suppressed ones', () => {
    const suppressed = new Set([emailHash('gone@x.co')])
    const leads = eligibleLeads(
      [
        { email: 'ok@x.co', persona: 'student', lang: 'ru' },
        { email: 'u@x.co', unsubscribed: true },
        { email: 'o@x.co', marketingOptIn: false },
        { email: 'Gone@x.co' },
      ],
      ALL,
      suppressed
    )
    expect(leads).toEqual([{ email: 'ok@x.co', firstName: '', lastName: '', segment: 'student', lang: 'ru', source: 'lead' }])
  })

  it('dedupes by lowercase email with members first', () => {
    const merged = dedupeRecipients(
      [{ email: 'a@x.co', firstName: 'User', lastName: '', segment: '', lang: 'en', source: 'user' }],
      [
        { email: 'a@x.co', firstName: 'Lead', lastName: '', segment: '', lang: 'he', source: 'lead' },
        { email: 'b@x.co', firstName: '', lastName: '', segment: '', lang: 'en', source: 'lead' },
      ]
    )
    expect(merged.map((r) => [r.email, r.source])).toEqual([['a@x.co', 'user'], ['b@x.co', 'lead']])
  })

  it('parses untrusted filters, falling back to members-only', () => {
    expect(parseAudienceFilter({})).toEqual({ kind: 'users', segment: 'all', lang: 'all' })
    expect(parseAudienceFilter({ kind: 'all', segment: 'student', lang: 'fr' })).toEqual({ kind: 'all', segment: 'student', lang: 'fr' })
    expect(parseAudienceFilter({ kind: 'everyone', segment: 'x', lang: 'de' })).toEqual({ kind: 'users', segment: 'all', lang: 'all' })
  })

  it('checks email shape', () => {
    expect(isDeliverableEmail('a@b.co')).toBe(true)
    for (const bad of ['a@b', 'a b@c.co', '@c.co', 'a@@c.co', '', 5, 'a@b.c']) expect(isDeliverableEmail(bad)).toBe(false)
  })
})

describe('newsletter audience: unverified emails', () => {
  it('excludes a member whose email is not marked verified, however the flag is missing or wrong', () => {
    const base = { email: 'victim@x.co', marketingOptIn: true }
    expect(eligibleUsers([{ ...base }, { ...base, emailVerified: false }, { ...base, emailVerified: 'true' }, { ...base, emailVerified: 1 }], ALL)).toEqual([])
    expect(eligibleUsers([{ ...base, emailVerified: true }], ALL).map((r) => r.email)).toEqual(['victim@x.co'])
  })

  describe('resolveAudience reads verification from Firebase Auth, not from the profile', () => {
    beforeEach(() => {
      h.authFails = false
      h.profiles = [
        { id: 'ok', data: { email: 'Ok@x.co', marketingOptIn: true } },
        { id: 'unverified', data: { email: 'victim@x.co', marketingOptIn: true } },
        { id: 'changed', data: { email: 'old@x.co', marketingOptIn: true } },
        { id: 'noauth', data: { email: 'ghost@x.co', marketingOptIn: true } },
        { id: 'forged', data: { email: 'forged@x.co', marketingOptIn: true, emailVerified: true } },
      ]
      h.authUsers = [
        { uid: 'ok', email: 'ok@x.co', emailVerified: true },
        { uid: 'unverified', email: 'victim@x.co', emailVerified: false },
        { uid: 'changed', email: 'new@x.co', emailVerified: true },
        { uid: 'forged', email: 'forged@x.co', emailVerified: false },
      ]
    })

    it('mails only members Auth lists as verified for the same address', async () => {
      const recipients = await resolveAudience({ kind: 'users', segment: 'all', lang: 'all' })
      expect(recipients.map((r) => r.email)).toEqual(['ok@x.co'])
    })

    it('never trusts an emailVerified value stored on the profile', async () => {
      const recipients = await resolveAudience({ kind: 'all', segment: 'all', lang: 'all' })
      expect(recipients.map((r) => r.email)).not.toContain('forged@x.co')
    })

    it('fails the whole send when Auth cannot be read', async () => {
      h.authFails = true
      await expect(resolveAudience({ kind: 'users', segment: 'all', lang: 'all' })).rejects.toThrow('auth down')
    })
  })
})
