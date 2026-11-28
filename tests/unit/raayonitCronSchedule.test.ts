import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { jerusalemClock } from '@/lib/inventory/raayonitDailySync'

// Vercel schedules in UTC: 01:00 and 02:00 UTC both fire, and the route only runs when it is 04:00 in Asia/Jerusalem.
const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] }).crons.filter((c) => c.path === '/api/cron/raayonit-sync')

describe('nightly Raayonit print-page sync at 04:00 Asia/Jerusalem', () => {
  it('is scheduled at 01:00 and 02:00 UTC, one of which is 04:00 in Israel all year', () => {
    expect(crons.map((c) => c.schedule).sort()).toEqual(['0 1 * * *', '0 2 * * *'])
    const hours = (day: string) => crons.map((c) => jerusalemClock(new Date(`${day}T0${c.schedule.split(' ')[1]}:00:00Z`)).hour).sort()
    expect(hours('2026-07-15')).toContain(4) // summer, UTC+3: the 01:00 UTC firing
    expect(hours('2026-12-15')).toContain(4) // winter, UTC+2: the 02:00 UTC firing
    expect(jerusalemClock(new Date('2026-07-15T01:00:00Z')).hour).toBe(4)
    expect(jerusalemClock(new Date('2026-12-15T02:00:00Z')).hour).toBe(4)
    expect(jerusalemClock(new Date('2026-12-15T01:00:00Z')).hour).toBe(3) // the other firing is skipped by the route
  })
  it('the route runs only at hour 4, behind CRON_SECRET, and the sync reads the print page first', () => {
    const route = readFileSync('app/api/cron/raayonit-sync/route.ts', 'utf8')
    expect(route).toContain('clock.hour !== 4')
    expect(route).toContain('CRON_SECRET')
    const sync = readFileSync('lib/inventory/raayonitDailySync.ts', 'utf8')
    expect(sync.indexOf('printListUrl()')).toBeGreaterThan(-1)
    expect(sync.indexOf('printListUrl()')).toBeLessThan(sync.indexOf('indexUrl()'))
  })
})
