import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { LANG_DIRECTION_SCRIPT } from '@/lib/i18n/langDirectionScript'
import { urlLanguage } from '@/lib/i18n/urlLanguage'

describe('a language named by the statement link', () => {
  it.each(['he', 'en', 'ru', 'fr', 'es'])('is read for %s', (lang) => {
    expect(urlLanguage('/accessibility', `?lang=${lang}`)).toBe(lang)
    expect(urlLanguage('/accessibility/', `?from=settings&lang=${lang}`)).toBe(lang)
  })

  it('is ignored elsewhere, and for anything but a supported code', () => {
    for (const path of ['/', '/join', '/privacy', '/accessibility-x']) expect(urlLanguage(path, '?lang=he')).toBeNull()
    for (const search of ['', '?lang=', '?lang=de', '?lang=HE', '?language=he']) expect(urlLanguage('/accessibility', search)).toBeNull()
  })

  // The inline script runs before React: run it against a fake document.
  const firstPaint = (pathname: string, search: string, saved: string | null, storageThrows = false) => {
    const root = { lang: 'en', dir: 'ltr', classList: { add: vi.fn() } }
    const localStorage = { getItem: () => { if (storageThrows) throw new Error('blocked'); return saved }, setItem: vi.fn() }
    new Function('location', 'localStorage', 'document', LANG_DIRECTION_SCRIPT)({ pathname, search }, localStorage, { documentElement: root })
    expect(localStorage.setItem).not.toHaveBeenCalled()
    return { lang: root.lang, dir: root.dir }
  }

  it('is applied before the first paint, over the saved language, without saving it', () => {
    expect(firstPaint('/accessibility', '?lang=he', 'ru')).toEqual({ lang: 'he', dir: 'rtl' })
    expect(firstPaint('/accessibility', '?lang=fr', null)).toEqual({ lang: 'fr', dir: 'ltr' })
    expect(firstPaint('/accessibility', '?lang=he', null, true)).toEqual({ lang: 'he', dir: 'rtl' })
  })

  it('leaves the saved language in place otherwise', () => {
    expect(firstPaint('/accessibility', '?lang=xx', 'he')).toEqual({ lang: 'he', dir: 'rtl' })
    expect(firstPaint('/privacy', '?lang=he', 'es')).toEqual({ lang: 'es', dir: 'ltr' })
  })

  it('is passed by the app from its sign-in screen', () => {
    expect(readFileSync('landly-mobile/src/app/(auth)/login.tsx', 'utf8')).toContain('openWebSheet(`/accessibility?lang=${lang}`)')
  })
})
