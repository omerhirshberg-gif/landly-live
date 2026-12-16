import { ACCESSIBILITY_EMAIL, ACCESSIBILITY_WHATSAPP, SUPPORT_WHATSAPP_LINK } from '@/lib/config'
import type { TranslationKey } from '@/lib/i18n/translations'

// The accessibility statement's structure (IS 5568), rendered by the website (components/legal/AccessibilityStatement.tsx)
// and the app (landly-mobile/src/app/settings/accessibility.tsx) so the two can't drift. Every statement must describe
// what the code does: update it when that changes, and move the date (a11y_updated_date).

export const ACCESSIBILITY_SECTIONS: { id: string; heading: TranslationKey; paragraphs?: TranslationKey[]; items?: TranslationKey[] }[] = [
  { id: 'level', heading: 'a11y_h_level', paragraphs: ['a11y_level_p'] },
  { id: 'keyboard', heading: 'a11y_h_keyboard', items: ['a11y_keyboard_1', 'a11y_keyboard_2', 'a11y_keyboard_3'] },
  { id: 'visual', heading: 'a11y_h_visual', items: ['a11y_visual_1', 'a11y_visual_2', 'a11y_visual_3'] },
  { id: 'limitations', heading: 'a11y_h_limits', items: ['a11y_limits_1', 'a11y_limits_2', 'a11y_limits_3', 'a11y_limits_4'] },
  { id: 'contact', heading: 'a11y_h_contact', paragraphs: ['a11y_contact_p'] },
]

/** The team's contact card under the contact section (no individual is named). `value` is a translation key, or a literal left-to-right value. */
export const ACCESSIBILITY_CONTACT: { label: TranslationKey; valueKey?: TranslationKey; value?: string; kind: 'name' | 'whatsapp' | 'email' }[] = [
  { label: 'a11y_contact_name', valueKey: 'a11y_contact_team', kind: 'name' },
  { label: 'a11y_contact_phone', value: ACCESSIBILITY_WHATSAPP, kind: 'whatsapp' },
  { label: 'a11y_contact_email', value: ACCESSIBILITY_EMAIL, kind: 'email' },
]

/** The WhatsApp chat with the team, the inquiry pre-filled (a11y_whatsapp_message). */
export const accessibilityWhatsAppLink = (message: string) => `${SUPPORT_WHATSAPP_LINK}?text=${encodeURIComponent(message)}`
