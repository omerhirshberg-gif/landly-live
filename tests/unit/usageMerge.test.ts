import { describe, expect, it } from 'vitest'
import { Timestamp } from 'firebase-admin/firestore'
import { mergeUsageData, usageMonthOfDocId, usageShardId } from '@/lib/usage/usageTypes'
import { sumLifetime } from '@/lib/usage/quota'

describe('usage shard ids', () => {
  it('names a shard after its month and maps every document back to its month', () => {
    expect(usageShardId('2026-10', 3)).toBe('2026-10_3')
    expect(usageMonthOfDocId('2026-10')).toBe('2026-10')
    expect(usageMonthOfDocId('2026-10_3')).toBe('2026-10')
    expect(usageMonthOfDocId('2026-13_3')).toBeNull()
    expect(usageMonthOfDocId('2026-10_10')).toBeNull()
    expect(usageMonthOfDocId('quota019')).toBeNull()
  })
})

describe('mergeUsageData', () => {
  it('adds every number, nested maps and daily buckets included, and keeps the first non-number', () => {
    const stamp = Timestamp.fromMillis(5)
    const merged = mergeUsageData([
      { projectId: 'p', updatedAt: stamp, gateway019: { smsOtpSent: 3 }, daily: { '01': { gateway019: { smsOtpSent: 3 } } } },
      undefined,
      { projectId: 'p', gateway019: { smsOtpSent: 4, whatsappOtpSent: 1 }, daily: { '01': { gateway019: { smsOtpSent: 1 } }, '02': { gateway019: { smsOtpSent: 3 } } } },
    ])
    expect(merged).toMatchObject({ projectId: 'p', updatedAt: stamp, gateway019: { smsOtpSent: 7, whatsappOtpSent: 1 }, daily: { '01': { gateway019: { smsOtpSent: 4 } }, '02': { gateway019: { smsOtpSent: 3 } } } })
  })
  it('is undefined when there is nothing', () => {
    expect(mergeUsageData([])).toBeUndefined()
    expect(mergeUsageData([undefined, null])).toBeUndefined()
  })
  it('does not mutate its inputs', () => {
    const a = { gateway019: { smsOtpSent: 1 } }
    mergeUsageData([a, { gateway019: { smsOtpSent: 2 } }])
    expect(a).toEqual({ gateway019: { smsOtpSent: 1 } })
  })
})

describe('sumLifetime with shards', () => {
  it('counts a month once: its legacy document plus its shards', () => {
    const total = sumLifetime([
      { id: '2026-10', data: { gateway019: { smsOtpSent: 100, whatsappOtpSent: 1 } } },
      { id: '2026-10_4', data: { gateway019: { smsOtpSent: 20 } } },
      { id: '2026-11_0', data: { gateway019: { whatsappOtpSent: 5 } } },
      { id: '2026-09_0', data: { gateway019: { smsOtpSent: 1000 } } },
      { id: 'quota019', data: { smsQuota: 5 } },
    ])
    expect(total).toEqual({ sms: 120, whatsapp: 6 })
  })
})
