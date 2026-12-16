// The cancel-request route writes the request and the voucher's lock together, and undoes both if the team can't be told.
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { Firestore, Timestamp } from 'firebase-admin/firestore'
import { isPassEligible, readPassVoucher } from '@/lib/wallet/passVoucher'

const sent = vi.hoisted(() => ({ team: vi.fn(), member: vi.fn() }))
vi.mock('@/lib/firebase/config', () => ({ db: {}, auth: {} }))
vi.mock('@/lib/email/sendCancellationRequest', () => ({ sendCancellationRequestToTeam: sent.team, sendCancellationAcknowledgement: sent.member }))
vi.mock('@/lib/auth/uidRateLimit', () => ({ checkUidRateLimit: async () => null }))
vi.mock('@/lib/auth/requestContext', () => ({ applicationOrigin: () => 'http://localhost:3000', isValidLang: () => true }))
vi.mock('@/lib/firebase/verifyRequestUser', () => ({ RequestAuthError: class extends Error {}, requireVerifiedCustomerUid: async () => 'u1' }))
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => db, getAdminAuth: () => ({ getUser: async () => ({ email: 'm@example.com' }) }) }))

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8787') {
  throw new Error('Run npm run test:emulator; only the isolated loopback emulator is permitted.')
}
const db = new Firestore({ projectId: 'demo-landly-payments' })
const now = Timestamp.now()
const get = async (path: string) => (await db.doc(path).get()).data()
const params = { params: Promise.resolve({ voucherId: 'w1' }) }
const post = async () => {
  const { POST } = await import('@/app/api/vouchers/[voucherId]/cancel-request/route')
  return POST(new Request('http://localhost/api/vouchers/w1/cancel-request', { method: 'POST', body: JSON.stringify({ confirm: true, lang: 'en' }) }), params)
}
const reset = async () => { for (const path of ['vouchers/w1', 'cancellationRequests/w1']) await db.doc(path).delete() }

beforeEach(async () => {
  vi.clearAllMocks()
  sent.team.mockResolvedValue(undefined)
  sent.member.mockResolvedValue(undefined)
  await reset()
  await db.doc('vouchers/w1').set({ userId: 'u1', status: 'active', amountAgorot: 9000, takenAt: now, redemptionKind: 'code_only', externalCode: 'X', fulfillmentType: 'raayonit_pool', expiresAt: Timestamp.fromMillis(now.toMillis() + 86_400_000) })
})
afterAll(async () => { await reset(); await db.terminate() })

it('locks the voucher with the request, once, and tells the team the type', async () => {
  const results = await Promise.all([post(), post()])
  expect(results.map((r) => r.status)).toEqual([200, 200])
  expect(sent.team).toHaveBeenCalledTimes(1)
  expect(sent.team.mock.calls[0][0]).toMatchObject({ type: 'raayonit_pool' })
  expect(await get('vouchers/w1')).toMatchObject({ cancellationPending: true, status: 'active' })
  expect(await get('cancellationRequests/w1')).toMatchObject({ status: 'pending', memberEmail: 'm@example.com' })
  // No Wallet pass (it carries the code) while the request is open.
  expect(isPassEligible(readPassVoucher(await db.doc('vouchers/w1').get() as never)!)).toBe(false)
})

it('unlocks again when the team could not be told', async () => {
  sent.team.mockRejectedValue(new Error('mail down'))
  expect((await post()).status).toBe(502)
  expect((await get('vouchers/w1'))?.cancellationPending).toBeUndefined()
  expect(await get('cancellationRequests/w1')).toBeUndefined()
})

it('lets a rejected request be sent again', async () => {
  await db.doc('cancellationRequests/w1').set({ userId: 'u1', status: 'rejected' })
  expect((await post()).status).toBe(200)
  expect(await get('cancellationRequests/w1')).toMatchObject({ status: 'pending' })
})

it('counts from a later written disclosure, so no 4-month declaration is needed', async () => {
  await db.doc('vouchers/w1').update({ takenAt: Timestamp.fromMillis(now.toMillis() - 16 * 86_400_000) })
  expect((await post()).status).toBe(409)
  await db.doc('orders/w1').set({ userId: 'u1', status: 'paid', disclosureEmailSentAt: Timestamp.fromMillis(now.toMillis() - 13 * 86_400_000) })
  expect((await post()).status).toBe(200)
  expect(await get('cancellationRequests/w1')).toMatchObject({ extended: false })
  await db.doc('orders/w1').delete()
})
