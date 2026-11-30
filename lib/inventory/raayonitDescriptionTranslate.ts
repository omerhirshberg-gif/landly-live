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
