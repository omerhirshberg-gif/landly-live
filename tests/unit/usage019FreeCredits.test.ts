import { describe, expect, it, vi } from 'vitest'
import { en } from '@/lib/admin/translations/en'
import { he } from '@/lib/admin/translations/he'
import { buildCostsCsv, buildMonthlyCostsEmail } from '@/lib/usage/monthlyCostsEmail'
import { buildQuota, freeCreditsLeft, sumLifetime } from '@/lib/usage/quota'
import { buildUnifiedReport, parseUsageSource, reportLines, type FxInfo, type SourceState, type UsageScope, type UsageSide, type UsageSource } from '@/lib/usage/usageReport'
import { emptyCounters } from '@/lib/usage/usageTypes'

// 019 account: SMS 1,005 = 1,000 purchased + 5 free bonus credits (the first 5 sends cost 0 ₪), WhatsApp 1,000 purchased.

vi.mock('@/lib/firebase/admin', () => ({ getAdminProjectId: () => 'landly-be752', getAdminDb: () => ({}) }))

const fx: FxInfo = { usdToIls: 3.2, updatedAt: '2026-11-16T05:00:00.000Z', source: 'boi', stale: false, verifiedAt: '2026-11' }
const NOW = new Date('2026-12-02T09:00:00Z')
const live: Record<UsageSide, SourceState> = { prod: { status: 'local', projectId: 'landly-be752' }, dev: { status: 'peer', projectId: 'landly-dev' } }

const source = (projectId: string, sms: number, whatsapp: number, extra: Partial<UsageSource> = {}): UsageSource => {
  const counters = emptyCounters()
  counters.gateway019.smsOtpSent = sms
  counters.gateway019.whatsappOtpSent = whatsapp
  return {
    projectId, month: '2026-11', months: ['2026-11'], counters,
    lifetime: { sms, whatsapp }, lifetimeBefore: { sms: 0, whatsapp: 0 }, quota: {},
    tranzila: { configured: false, transactions: 0, volumeIls: 0, unavailable: false }, subscriptions: [], ...extra,
  }
}
const build = (scope: UsageScope, prod: UsageSource | null, dev: UsageSource | null) =>
  buildUnifiedReport({ month: '2026-11', scope, own: 'prod', environment: 'prod', sides: { prod, dev }, sources: live, fx, now: NOW })
const line = (r: ReturnType<typeof build>, id: string) => reportLines(r).find((l) => l.skuId === id)!

describe('019 SMS free bonus credits', () => {
  it('4 / 1,005: costs 0.00 and leaves 1 free credit', () => {
    const r = build('dev', source('landly-be752', 0, 0), source('landly-dev', 4, 1))
    expect(line(r, 'sms019Otp')).toMatchObject({ used: 4, billable: 0, netIls: 0, grossIls: expect.closeTo(0.08, 6) })
    expect(r.quota.sms).toMatchObject({ sent: 4, quota: 1005, free: 5, purchased: 1000, freeRemaining: 1, remaining: 1001, status: 'ok' })
  })

  it('exactly 5 sends are still free; the 6th bills one SMS', () => {
    expect(line(build('dev', null, source('landly-dev', 5, 0)), 'sms019Otp')).toMatchObject({ billable: 0, netIls: 0 })
    const six = line(build('dev', null, source('landly-dev', 6, 0, { lifetime: { sms: 6, whatsapp: 0 } })), 'sms019Otp')
    expect(six.billable).toBe(1)
    expect(six.netIls).toBeCloseTo(0.02, 6)
  })

  it('the free credits are lifetime: already used by earlier months, a later month pays in full', () => {
    const later = source('landly-be752', 10, 0, { lifetime: { sms: 15, whatsapp: 0 }, lifetimeBefore: { sms: 5, whatsapp: 0 } })
    expect(line(build('prod', later, null), 'sms019Otp')).toMatchObject({ billable: 10 })
    expect(line(build('prod', later, null), 'sms019Otp').netIls).toBeCloseTo(0.2, 6)
    expect(freeCreditsLeft('sms', 3)).toBe(2)
    expect(freeCreditsLeft('sms', 99)).toBe(0)
    expect(freeCreditsLeft('whatsapp', 0)).toBe(0)
  })

  it('sums lifetime before a month only', () => {
    const docs = [
      { id: '2026-10', data: { gateway019: { smsOtpSent: 3 } } },
      { id: '2026-11', data: { gateway019: { smsOtpSent: 4 } } },
    ]
    expect(sumLifetime(docs).sms).toBe(7)
    expect(sumLifetime(docs, '2026-11').sms).toBe(3)
  })

  it('derives the earlier-months split for an older peer that does not send it', () => {
    const parsed = parseUsageSource({ projectId: 'landly-dev', month: '2026-11', counters: { gateway019: { smsOtpSent: 4, whatsappOtpSent: 1 } }, lifetime: { sms: 4, whatsapp: 1 } })!
    expect(parsed.lifetimeBefore).toEqual({ sms: 0, whatsapp: 0 })
  })
})

describe('019 WhatsApp 1 / 1,000 in DEV', () => {
  const prod = source('landly-be752', 0, 0)
  const dev = source('landly-dev', 4, 1)
  it('prices one message at 0.075 and keeps the quota at 1,000 with no bonus', () => {
    const r = build('combined', prod, dev)
    expect(line(r, 'wa019Otp')).toMatchObject({ used: 1, billable: 1, byEnv: { prod: 0, dev: 1 } })
    expect(line(r, 'wa019Otp').netIls).toBeCloseTo(0.075, 6)
    expect(r.quota.whatsapp).toMatchObject({ sent: 1, quota: 1000, free: 0, remaining: 999 })
    expect(r.quota.sms).toMatchObject({ sent: 4, quota: 1005, remaining: 1001 })
  })

  it('shows up in Combined, the DEV tab, and nothing in the PROD tab', () => {
    expect(line(build('combined', prod, dev), 'wa019Otp').used).toBe(1)
    expect(line(build('dev', prod, dev), 'wa019Otp').used).toBe(1)
    expect(line(build('prod', prod, dev), 'wa019Otp').used).toBe(0)
    expect(build('combined', prod, dev).totals.netIls).toBeCloseTo(0.075, 6)
  })

  it('reaches the email and the CSV with the free SMS at 0.00', () => {
    const r = build('combined', prod, dev)
    const csv = buildCostsCsv(r)
    expect(csv).toMatch(/019 SMS OTP,messages,4,5,0,/)
    expect(csv).toMatch(/019 WhatsApp OTP,messages,1,0,1,/)
    for (const lang of ['en', 'he'] as const) {
      const mail = buildMonthlyCostsEmail(r, lang)
      expect(mail.text).toContain('019 SMS OTP')
      expect(mail.text).toContain('019 WhatsApp OTP')
    }
  })

  it('buildQuota applies the bonus only to SMS', () => {
    const q = buildQuota({ sent: { sms: 4, whatsapp: 1 } })
    expect(q.sms.freeRemaining).toBe(1)
    expect(q.whatsapp.freeRemaining).toBe(0)
  })

  it('has the new quota strings in both languages', () => {
    for (const key of ['usage.quota.composition', 'usage.quota.freeLeft'] as const) {
      expect(en[key]).toBeTruthy()
      expect(he[key]).toBeTruthy()
    }
  })
})
