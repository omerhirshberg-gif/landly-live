import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { offerFromWire, offerToWire, toOfferDocument } from '@/lib/offers/offerDocument'
import { matchesKashrut } from '@/lib/offers/kosher'

// The public offers API (app/api/public/offers/route.ts) parses each Firestore offer with toOfferDocument and sends it as JSON; the website and the
// app read it back with offerFromWire. The kashrut levels must survive that trip: when the parser dropped them, the app's "Kosher Mehadrin" filter
// answered 0 results while the website (on a newer server) found 20.
const stored = {
  title: 'Pizza', businessName: 'Pizza Story', fulfillmentType: 'raayonit_pool', perkScope: 'raayonit_chain',
  kosherBranchCount: 2, mehadrinBranchCount: 1,
  branches: [
    { name: 'דיזנגוף', city: 'תל אביב', address: 'דיזנגוף 5, תל אביב', phone: '', kosher: true, kosherLevel: 'mehadrin' },
    { name: 'הרצל', city: 'חיפה', address: 'הרצל 1, חיפה', phone: '', kosher: true },
    { name: 'יפו', city: 'ירושלים', address: 'יפו 3, ירושלים', phone: '', kosher: false },
  ],
}
const roundTrip = (data: Record<string, unknown>) => offerFromWire(JSON.parse(JSON.stringify(offerToWire(toOfferDocument('o1', data)))))!

describe('kashrut on the public offers wire', () => {
  it('keeps mehadrinBranchCount and kosherBranchCount', () => {
    const offer = roundTrip(stored)
    expect([offer.kosherBranchCount, offer.mehadrinBranchCount]).toEqual([2, 1])
  })

  it("keeps each branch's level (a kosher branch stored before levels existed reads as plain kosher)", () => {
    expect(roundTrip(stored).branches!.map((b) => [b.kosher, b.kosherLevel])).toEqual([[true, 'mehadrin'], [true, 'kosher'], [false, undefined]])
  })

  it('lets the Kosher Mehadrin filter find the offer after the trip', () => {
    const offer = roundTrip(stored)
    expect([matchesKashrut(offer, 'kosher'), matchesKashrut(offer, 'mehadrin')]).toEqual([true, true])
    expect(matchesKashrut(roundTrip({ ...stored, mehadrinBranchCount: 0 }), 'mehadrin')).toBe(false)
  })
})

const require = createRequire(import.meta.url)
const { API_CONTRACT_FILES, checkApiContract } = require('../../landly-mobile/config/apiContractGuard.js') as {
  API_CONTRACT_FILES: string[]
  checkApiContract: (i: { profile: string; uncommitted: string[]; ahead: string[] | null }) => { ok: boolean; problems: string[]; branch: string | null }
}

describe('OTA guard: the offer parser must match the deployed API', () => {
  it('watches the files that shape the public offers API', () => {
    expect(API_CONTRACT_FILES).toEqual(['lib/offers/offerDocument.ts', 'lib/offers/branches.ts', 'lib/offers/kosher.ts'])
  })

  it('passes a clean tree whose parser commits are all on the deploy branch', () => {
    expect(checkApiContract({ profile: 'testflight', uncommitted: [], ahead: [] })).toEqual({ ok: true, problems: [], branch: 'development' })
    expect(checkApiContract({ profile: 'production', uncommitted: [], ahead: [] }).branch).toBe('main')
  })

  it('blocks uncommitted parser changes, parser commits not deployed yet, and an unreadable deploy branch', () => {
    expect(checkApiContract({ profile: 'testflight', uncommitted: ['lib/offers/kosher.ts'], ahead: [] }).ok).toBe(false)
    const ahead = checkApiContract({ profile: 'production', uncommitted: [], ahead: ['abc1234'] })
    expect([ahead.ok, ahead.problems[0]]).toEqual([false, expect.stringContaining('origin/main')])
    expect(checkApiContract({ profile: 'testflight', uncommitted: [], ahead: null }).ok).toBe(false)
    expect(checkApiContract({ profile: 'preview', uncommitted: [], ahead: [] }).ok).toBe(false)
  })
})
