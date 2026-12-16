import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { en } from '@/lib/admin/translations/en'
import { he } from '@/lib/admin/translations/he'
import type { UsageReport, VercelMeter } from '@/lib/usage/usageReport'

// The Vercel Pro row's three states on /admin/system/costs, in both admin languages.
let dict: Record<string, unknown> = en
vi.mock('@/lib/admin/translations', () => ({
  useAdminT: () => ({ locale: dict === he ? 'he' : 'en', t: (key: string) => String(dict[key] ?? key) }),
}))
vi.mock('@/lib/admin/adminSession', () => ({ adminFetch: vi.fn() }))

const { default: FixedSubscriptions } = await import('@/components/admin/usage/FixedSubscriptions')

const render = (vercel: VercelMeter) => {
  const report = {
    environment: 'prod',
    scope: 'combined',
    fx: { usdToIls: 3.7 },
    fixed: { lines: [{ id: 'vercelPro', label: 'Vercel Pro', kind: 'subscription', status: 'billed', netIls: 74, price: { amount: 20, currency: 'USD' }, plan: { amount: 20, currency: 'USD', active: true }, vercel }] },
  } as unknown as UsageReport
  return renderToStaticMarkup(createElement(FixedSubscriptions, { report, onSaved: () => {} }))
}

describe.each([
  ['en', en, 'Live meter not configured', 'Live meter unavailable', 'Vercel could not be reached. Showing the plan fee.'],
  ['he', he, 'המד החי לא מוגדר', 'מד שימוש חי אינו זמין', 'לא ניתן היה להתחבר ל-Vercel. מוצגים דמי המנוי.'],
])('Vercel Pro row (%s)', (_locale, d, off, unavailable, detail) => {
  it('says "not configured" only when there is no token', () => {
    dict = d
    const html = render({ state: 'notConfigured' })
    expect(html).toContain(off)
    expect(html).not.toContain(unavailable)
    expect(html).not.toContain(detail)
  })
  it('says "unavailable" above the explanation when Vercel fails with a token set', () => {
    dict = d
    const html = render({ state: 'unreachable' })
    expect(html).not.toContain(off)
    expect(html.indexOf(unavailable)).toBeGreaterThan(-1)
    expect(html.indexOf(detail)).toBeGreaterThan(html.indexOf(unavailable))
  })
  it('shows the figures, and neither headline, when live', () => {
    dict = d
    const html = render({ state: 'live', snapshot: { fetchedAt: '2026-12-16T09:00:00Z', cycleStart: '2026-12-05T08:00:00Z', cycleEnd: '2027-01-05T08:00:00Z', includedUsedUsd: 2.64, includedLimitUsd: 20, overageUsd: 0 } })
    expect(html).toContain('$2.64 / $20.00')
    expect(html).not.toContain(off)
    expect(html).not.toContain(unavailable)
  })
})
