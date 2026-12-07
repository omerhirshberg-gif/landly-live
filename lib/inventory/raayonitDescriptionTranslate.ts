// Translates a venue's descriptions (he -> en, ru, fr, es) with the names protected (lib/translate/protectNames.ts), and keeps the cost at zero when the
// Hebrew text did not change: a translation is reused when it exists for the same note and was made with the current name list. No server-only import, so
// the tests drive it with a fake translator.
import type { Translator } from '@/lib/translate/offerTranslations'
import { NAME_GLOSSARY_VERSION, protectedTranslator } from '@/lib/translate/protectNames'
import { NOTE_LANGS, noteKey, type NoteTranslations } from './raayonitDescription'

export interface TranslateReport { unmapped: Set<string>; failed: { lang: string; text: string }[]; sent: number; chars: number }
export const newReport = (): TranslateReport => ({ unmapped: new Set(), failed: [], sent: 0, chars: 0 })

/**
 * The translations of `notes` (Hebrew), by note key. Only notes with no usable translation are sent; the result holds exactly the notes given (a note that
 * is no longer used is dropped). With no translator nothing is sent and what is already stored is kept.
 */
export async function translateNotes(notes: readonly string[], existing: NoteTranslations | undefined, translator: Translator | null, report: TranslateReport = newReport()): Promise<NoteTranslations> {
  const unique = new Map<string, string>()
  for (const n of notes) if (n.trim()) unique.set(noteKey(n), n)
  const out: NoteTranslations = {}
  for (const key of unique.keys()) if (existing?.[key]) out[key] = { ...existing[key]! }
  if (!translator) return out
  const protectedOne = protectedTranslator(translator, report)
  for (const lang of NOTE_LANGS) {
    const todo = [...unique].filter(([key]) => !(out[key]?.v === NAME_GLOSSARY_VERSION && out[key]?.[lang]))
    if (todo.length === 0) continue
    const results = await protectedOne.translate(todo.map(([, text]) => text), lang, 'he')
    report.sent += todo.length
    report.chars += todo.reduce((n, [, text]) => n + text.length, 0)
    todo.forEach(([key], i) => {
      const text = results[i]?.trim()
      // A note keeps the version only when every language is current; a language that failed is left out (the page shows the Hebrew note).
      const entry = out[key] ?? {}
      if (text) entry[lang] = text
      else delete entry[lang]
      out[key] = entry
    })
  }
  for (const key of unique.keys()) {
    const e = out[key]
    if (e && NOTE_LANGS.every((l) => e[l])) e.v = NAME_GLOSSARY_VERSION
    else if (e) delete e.v
  }
  return out
}

/** A card's stored translations without its description when that was made with an older name list (so it is translated again). A card whose description was reviewed (`descriptionReviewed`) keeps it. */
export function reusableTranslations<T extends { fields: Record<string, Record<string, unknown> | undefined> } | null | undefined>(translations: T, glossaryV: unknown, reviewed: unknown = false): T {
  if (!translations || glossaryV === NAME_GLOSSARY_VERSION || reviewed === true) return translations
  const fields = Object.fromEntries(Object.entries(translations.fields).map(([lang, byField]) => {
    const { description: _drop, ...rest } = (byField ?? {}) as Record<string, unknown>
    return [lang, rest]
  }))
  return { ...translations, fields } as T
}

/** The languages a description is shown in besides Hebrew. */
export const DESCRIPTION_LANGS = ['en', 'ru', 'fr', 'es'] as const

/**
 * The languages whose "About the business" text would still show the Hebrew: no stored translation, an empty one, one still in Hebrew, or one made
 * for a different Hebrew text (its `sourceHash` is not `hash`). Empty when the card has no description. Pure, so the sync and the tests share it.
 */
export function hebrewOnlyDescriptionLangs(description: string, translations: unknown, hash: string): string[] {
  if (!description.trim()) return []
  const fields = (translations as { fields?: Record<string, { description?: { text?: unknown; sourceHash?: unknown } } | undefined> } | null | undefined)?.fields ?? {}
  return DESCRIPTION_LANGS.filter((lang) => {
    const entry = fields[lang]?.description
    const text = typeof entry?.text === 'string' ? entry.text.trim() : ''
    return !text || /[א-ת]/.test(text) || entry?.sourceHash !== hash
  })
}

/** Whether an offer is a Raayonit card (the catalogue sync's), whose prose names must survive translation. */
export const isRaayonitCard = (offer: { fulfillmentType?: unknown; source?: unknown }): boolean => offer.fulfillmentType === 'raayonit_pool' || offer.source === 'raayonit-sync'

/**
 * The translator for one offer: a Raayonit card's through the name-protecting translator (so "אווזי" stays "Avazi" and a result that lost a name is
 * dropped rather than saved), any other offer's as it is. The admin's "Translate missing" and the catalogue sync then treat a Raayonit card alike.
 */
export function translatorForOffer(offer: { fulfillmentType?: unknown; source?: unknown }, base: Translator, report?: TranslateReport): Translator {
  return isRaayonitCard(offer) ? protectedTranslator(base, report) : base
}

/**
 * A reviewed "About the business" text (`machine: false`, written by a person) as overrides, for as long as it was written for the current Hebrew
 * (`sourceHash` is `hash`). The sync passes them on, so it keeps the reviewed wording; once the Hebrew changes the hash no longer matches and the
 * description is translated again.
 */
export function reviewedDescriptionOverrides(translations: unknown, hash: string): Partial<Record<(typeof DESCRIPTION_LANGS)[number], { description: string }>> {
  const fields = (translations as { fields?: Record<string, { description?: { text?: unknown; sourceHash?: unknown; machine?: unknown } } | undefined> } | null | undefined)?.fields ?? {}
  const out: Partial<Record<(typeof DESCRIPTION_LANGS)[number], { description: string }>> = {}
  for (const lang of DESCRIPTION_LANGS) {
    const e = fields[lang]?.description
    if (e && e.machine === false && e.sourceHash === hash && typeof e.text === 'string' && e.text.trim()) out[lang] = { description: e.text }
  }
  return out
}
