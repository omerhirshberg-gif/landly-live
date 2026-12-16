import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { translations, type Lang } from '@/lib/i18n/translations'
import { ACCESSIBILITY_CONTACT, accessibilityWhatsAppLink } from '@/lib/legal/accessibilityStatement'

const LANGS = Object.keys(translations) as Lang[]
const web = readFileSync('components/legal/AccessibilityStatement.tsx', 'utf8')
const native = readFileSync('landly-mobile/src/app/settings/accessibility.tsx', 'utf8')

describe('the accessibility line is WhatsApp only', () => {
  it('is one WhatsApp row with the team number, and no phone row', () => {
    expect(ACCESSIBILITY_CONTACT.map((row) => row.kind)).toEqual(['name', 'whatsapp', 'email'])
    expect(ACCESSIBILITY_CONTACT[1]!.value).toBe('+972 55-288-9033')
  })

  it.each(LANGS)('labels it "WhatsApp" and pre-fills an inquiry in %s', (lang) => {
    expect(translations[lang].a11y_contact_phone).toBe('WhatsApp')
    const url = new URL(accessibilityWhatsAppLink(translations[lang].a11y_whatsapp_message))
    expect(url.origin + url.pathname).toBe('https://wa.me/972552889033')
    expect(url.searchParams.get('text')).toBe(translations[lang].a11y_whatsapp_message)
    expect(translations[lang].a11y_whatsapp_hint).toContain('WhatsApp')
  })

  it('never offers a voice call, on the web or in the app', () => {
    for (const source of [web, native, readFileSync('lib/config.ts', 'utf8').split('ACCESSIBILITY_WHATSAPP')[1]!]) expect(source).not.toMatch(/tel:|PHONE_LINK/)
    expect(translations.es.a11y_contact_p).not.toContain('llámanos')
  })

  it('opens the WhatsApp app when the system allows, else wa.me, and says so to screen readers', () => {
    expect(native).toContain('Linking.canOpenURL(app)')
    expect(native).toContain('whatsapp://send?phone=${SUPPORT_WHATSAPP_NUMBER}&text=${encodeURIComponent(message)}')
    expect(native).toContain("accessibilityRole={link ? 'link' : 'text'}")
    expect(native).toContain("accessibilityHint={whatsapp ? t('a11y_whatsapp_hint') : undefined}")
    expect(web).toContain("'aria-label': `${t(row.label)}: ${value}. ${t('a11y_whatsapp_hint')}`")
    expect(web).toContain('<bdi dir="ltr">{value}</bdi>')
  })
})
