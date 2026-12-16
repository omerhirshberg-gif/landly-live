import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BADGE_SEPARATOR, fitBadge, MIN_SCALE } from '@/lib/offers/badgeFit'
import { translations } from '@/lib/i18n/translations'

describe('the best-value strip on a denomination tile', () => {
  it('keeps full size on one line when there is room', () => {
    expect(fitBadge(105, 96, [50, 38])).toEqual({ split: false, scale: 1 })
  })
  it('shrinks on one line down to the floor', () => {
    expect(fitBadge(82, 100, [50, 38])).toEqual({ split: false, scale: 0.82 })
  })
  it('breaks in two rather than shrink past the floor', () => {
    expect(fitBadge(81, 158, [78, 66])).toEqual({ split: true, scale: 1 })
    expect(fitBadge(81, 158, [90, 66])).toEqual({ split: true, scale: 0.9 })
    expect(fitBadge(81, 100, [50, 38]).split).toBe(true)
  })
  it('waits for a measurement', () => {
    expect(fitBadge(0, 0, [])).toEqual({ split: false, scale: 1 })
  })
  it.each(['en', 'he', 'ru', 'fr', 'es'] as const)('%s has one place to break, with the percent in the second line', (lang) => {
    const parts = translations[lang].raayonit_best_value.split(BADGE_SEPARATOR)
    expect(parts).toHaveLength(2)
    expect(parts[1]).toContain('{percent}')
  })
  it.each(['components/raayonit/RaayonitHero.tsx', 'landly-mobile/src/components/RaayonitHero.tsx'])('%s draws the strip through fitBadge', (path) => {
    expect(readFileSync(path, 'utf8')).toContain('fitBadge(')
  })
  it('uses the same floor for the native system shrink', () => {
    expect(MIN_SCALE).toBe(0.82)
    expect(readFileSync('landly-mobile/src/components/RaayonitHero.tsx', 'utf8')).toContain('minimumFontScale={MIN_SCALE}')
  })
})
