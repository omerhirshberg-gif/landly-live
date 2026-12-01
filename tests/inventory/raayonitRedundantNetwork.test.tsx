import { renderToStaticMarkup } from 'react-dom/server'
import { Timestamp } from 'firebase-admin/firestore'
import { describe, expect, it, vi } from 'vitest'
import { coveringCards, redundantNetworkCards, redundantRetireFields } from '@/lib/inventory/raayonitRedundantNetwork'
import { planStaleSettle } from '@/lib/inventory/raayonitStaleChanges'
import { planPrintReconcile, type ReconCard } from '@/lib/inventory/raayonitPrintReconcile'
import type { ExistingCard } from '@/lib/inventory/raayonitLiveDiff'
import type { ChangedRow } from '@/lib/inventory/raayonitChangedList'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/admin/translations', async (orig) => {
  const real = await orig<typeof import('@/lib/admin/translations')>()
  return { ...real, useAdminT: () => ({ t: (k: string, v?: Record<string, unknown>) => real.translate('he', k as never, v as never), locale: 'he', dir: 'rtl', tn: () => '' }) }
})

// ADAM HOTELS (Raayonit network 259 in our catalogue) groups four hotels we already hold as their own cards. It must never be a second card for them.
const HOTELS = [
  { name: 'מלון 1935', address: 'רחוב ברנר 5, תל אביב' },
  { name: 'מלון פיורי 41', address: 'מונטיפיורי 41, תל אביב' },
  { name: 'אדם בוטיק', address: 'הירקון 100, תל אביב' },
  { name: 'מלון איב', address: 'שדרת התמרים 2, אילת' },
]
const card = (id: string, sourceKey: string, brandName: string, branches: { name?: string; address?: string }[], extra: Partial<ExistingCard> = {}): ExistingCard =>
  ({ id, sourceKey, brandName, published: true, pending: false, branches, ...extra })
const hotelCards = HOTELS.map((h, i) => card(`h${i}`, `raayonit:l-${700 + i}`, h.name, [h]))
const adam = card('adam', 'raayonit:259', 'ADAM HOTELS', HOTELS, { nameEn: 'ADAM HOTELS' })

describe('redundant network cards', () => {
  it('a network whose every business has its own card is redundant, and names the covering cards', () => {
    expect(coveringCards('259', HOTELS, hotelCards)).toEqual(['h0', 'h1', 'h2', 'h3'])
    expect(redundantNetworkCards([adam, ...hotelCards]).map((r) => r.card.id)).toEqual(['adam'])
  })
  it('is not redundant while any business lacks its own live card', () => {
    expect(coveringCards('259', HOTELS, hotelCards.slice(0, 3))).toBeNull()
    expect(coveringCards('259', HOTELS, [...hotelCards.slice(0, 3), { ...hotelCards[3]!, published: false }])).toBeNull()
  })
  it('a same-named card at another address does not cover the branch', () => {
    const moved = hotelCards.map((c, i) => (i === 0 ? { ...c, branches: [{ name: 'מלון 1935', address: 'דיזנגוף 1, תל אביב' }] } : c))
    expect(coveringCards('259', HOTELS, moved)).toBeNull()
  })
  it('never applies to a chain whose branches are its own name, nor to a non-network key', () => {
    const chain = card('c', 'raayonit:301', 'ארומה', [{ name: 'ארומה', address: 'קניון עזריאלי, תל אביב' }])
    expect(redundantNetworkCards([chain, ...hotelCards])).toEqual([])
    expect(coveringCards('l-259', HOTELS, hotelCards)).toBeNull()
  })
  it('retiring writes a replaced card that nothing revives or republishes', () => {
    expect(redundantRetireFields(adam, 'h0', 1)).toMatchObject({ published: false, sourceKey: 'retired:adam', archivedSourceKey: 'raayonit:259', supersededBy: 'h0' })
  })
  it('a pending "new business" row for the network is settled as redundant_network', () => {
    const row = { id: 'r1', data: { status: 'pending', supplierId: 'raayonit', kind: 'added', key: 'raayonit:259', nameHe: 'ADAM HOTELS', detectedAt: Timestamp.now(), payload: { brand: { key: '259', nameHe: 'ADAM HOTELS', nameEn: 'ADAM HOTELS', branches: HOTELS } } } }
    expect(planStaleSettle([row], hotelCards).map((s) => s.reason)).toEqual(['redundant_network'])
  })
})

describe('the print step and network cards', () => {
  const recon = (c: ExistingCard, branchNames: string[] = []): ReconCard => ({ id: c.id, sourceKey: c.sourceKey, brandName: c.brandName, nameEn: c.nameEn, published: true, branchNames } as ReconCard)
  const list = { rows: HOTELS.map((h) => ({ section: 'מלונות', category: null, name: h.name, location: '', phone: '' })), sections: [{ title: 'מלונות', category: null, count: 4 }] }
  it('a network card stays listed while the print page names its businesses (no hide-then-revive flicker)', () => {
    expect(planPrintReconcile([recon(adam, HOTELS.map((h) => h.name))], list).hide).toEqual([])
  })
  it('is hidden when the print page names none of them', () => {
    expect(planPrintReconcile([recon(adam, ['מלון אחר'])], list).hide.map((h) => h.id)).toEqual(['adam'])
  })
})

describe('the review table', () => {
  const row = (over: Partial<ChangedRow>): ChangedRow => ({
    state: 'new_business', autoApplied: false, id: 'x', group: 'added', kind: 'added', nameHe: 'אווזי תל אביב', nameEn: 'Avazi Tel Aviv', details: [], changes: [], omitted: 0,
    summary: '', source: 'nightly', status: 'pending', at: '2026-12-01T02:00:00.000Z', ...over,
  })
  it('one Approve and a quiet Ignore per row, a returning business labelled as such, the time isolated left to right', async () => {
    const { default: ChangesTable } = await import('@/components/admin/inventory/ChangesTable')
    const html = renderToStaticMarkup(<ChangesTable rows={[row({ returning: true })]} actions={{ busy: false, onApprove: () => {}, onIgnore: () => {}, onDismissError: () => {} }} />)
    expect(html.match(/data-testid="approve"/g)).toHaveLength(2) // table row + stacked mobile row
    expect(html.match(/data-testid="ignore"/g)).toHaveLength(2)
    expect(html).toContain('חזר לרעיונית')
    expect(html).toContain('היה בקטלוג והוסר')
    expect(html).not.toContain('לא היה בקטלוג')
    expect(html).toMatch(/<bdi dir="ltr"[^>]*>[^<]*2026/)
  })
  it('a log table has no actions', async () => {
    const { default: ChangesTable } = await import('@/components/admin/inventory/ChangesTable')
    const html = renderToStaticMarkup(<ChangesTable rows={[row({ status: 'approved', state: 'reviewed', kind: 'updated', group: 'updated' })]} />)
    expect(html).not.toContain('data-testid="approve"')
  })
})
