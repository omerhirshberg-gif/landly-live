import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangContext } from '@/lib/i18n/LangProvider'
import { RTL_LANGS, translations, type Lang, type TranslationKey } from '@/lib/i18n/translations'

const authState: { user: Record<string, unknown> | null } = { user: null }

vi.mock('next/navigation', () => ({ usePathname: () => '/settings/notifications', useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }) }))
vi.mock('@/lib/firebase/useAuth', () => ({ useAuth: () => ({ user: authState.user, loading: false }) }))
vi.mock('@/components/auth/useOnboardingGuard', () => ({ useOnboardingGuard: () => false }))
vi.mock('@/lib/firebase/users', () => ({}))
vi.mock('@/lib/account/webSession', () => ({ webSessionId: () => 'a'.repeat(32) }))
vi.mock('@/lib/firebase/useMemberProfile', () => ({
  invalidateMemberProfile: vi.fn(),
  useMemberProfile: () => ({ profile: { notificationsOptIn: false, marketingOptIn: true } }),
}))
vi.mock('@/components/layout/Navbar', () => ({ default: () => null }))

const { default: NotificationsPage } = await import('@/app/settings/notifications/page')

function render(lang: Lang, signedIn = true) {
  authState.user = signedIn ? { uid: 'u1' } : null
  const t = (key: TranslationKey) => translations[lang][key]
  const isRtl = (RTL_LANGS as readonly string[]).includes(lang)
  return renderToStaticMarkup(createElement(LangContext.Provider, { value: { lang, setLang: () => {}, t, isRtl } }, createElement(NotificationsPage)))
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;')
const read = (path: string) => readFileSync(path, 'utf8')
const LANGS = ['en', 'he', 'ru', 'fr', 'es'] as const

describe('/settings/notifications', () => {
  // The server knows nothing about the browser or the deployment's answer: it renders the push row in its checking
  // state, so the email switch is already in its final place.
  it.each(LANGS)('server-renders the push row as a disabled placeholder above the marketing switch (%s)', (lang) => {
    const html = render(lang)
    const t = translations[lang]
    expect(html.match(/role="switch"/g)).toHaveLength(2)
    const push = html.match(/<button[^>]*aria-busy="true"[^>]*>/)?.[0]
    expect(push).toContain('disabled=""')
    expect(html.indexOf(esc(t.notif_push_sub))).toBeGreaterThan(-1)
    expect(html.indexOf(esc(t.notif_push_sub))).toBeLessThan(html.indexOf(esc(t.settings_marketing_sub)))
    expect(html).toContain(esc(t.settings_marketing_sub))
    expect(html).not.toContain('<dialog')
  })

  it('puts the push row above marketing emails', () => {
    const page = read('app/settings/notifications/page.tsx')
    expect(page.indexOf('<PushToggle')).toBeGreaterThan(-1)
    expect(page.indexOf('<MarketingToggle')).toBeGreaterThan(page.indexOf('<PushToggle'))
  })

  it('shows a guest no switches', () => {
    expect(render('en', false)).not.toContain('role="switch"')
  })

  it.each(LANGS)('has all the copy (%s)', (lang) => {
    for (const key of ['notif_title', 'notif_row_sub', 'notif_row_sub_app', 'notif_push_title', 'notif_push_sub', 'notif_push_blocked', 'notif_push_blocked_app', 'notif_push_open_settings', 'notif_push_error', 'notif_push_install', 'notif_push_install_step1', 'notif_push_install_step2', 'notif_push_install_step3'] as const) {
      expect(translations[lang][key], key).toBeTruthy()
    }
  })
})

describe('the app Notifications screen', () => {
  const dir = 'landly-mobile/src/app/settings'

  it('is registered in the settings stack and opened from a bell row', () => {
    expect(read(`${dir}/_layout.tsx`)).toContain('<Stack.Screen name="notifications" />')
    const index = read(`${dir}/index.tsx`)
    expect(index).toContain(`icon="bell" title={t('notif_title')} subtitle={t('notif_row_sub_app')} onPress={() => router.push('/settings/notifications')}`)
    expect(index).not.toContain('MarketingToggle')
  })

  it('holds the push switch above the marketing switch', () => {
    const screen = read(`${dir}/notifications.tsx`)
    expect(screen.indexOf('<PushToggle')).toBeGreaterThan(-1)
    expect(screen.indexOf('<MarketingToggle')).toBeGreaterThan(screen.indexOf('<PushToggle'))
  })
})
