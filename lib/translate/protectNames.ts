// Proper nouns must come out of the translator exactly as the business spells them. Before a Hebrew text goes to Cloud Translation, every known brand, city
// and landmark in it is written in the target language's official spelling ("ב-Netanya", "Макс Бреннер"): a translator keeps a name that is already
// written as one, and the sentence around it stays natural (an opaque placeholder such as ⟦N1⟧ was mangled and broke the grammar). Afterwards the result is
// checked: if a name is not in it, that language's result is dropped, so the page shows the Hebrew text instead of a wrong name. Pure.
import { OFFICIAL_BRAND_NAMES, type BrandLang } from '../inventory/raayonitBrandNames'
import { cityName } from '../inventory/raayonitPlaceNames'
import { ISRAEL_CITY_COORDS } from '../israelCities'
import type { Translator } from './offerTranslations'

/** Bump when the protected names change: descriptions translated with an older list are translated again. */
export const NAME_GLOSSARY_VERSION = 1

export const PROTECT_LANGS = ['en', 'ru', 'fr', 'es'] as const
export interface ProtectedName { he: string; to: Record<BrandLang, string> }

// Landmarks and quarters that appear in venue descriptions (cities come from ISRAEL_CITY_COORDS).
const LANDMARKS: readonly (readonly [string, string, string])[] = [
  ['מחנה יהודה', 'Mahane Yehuda', 'Махане-Иегуда'],
  ['נמל תל אביב', 'Tel Aviv Port', 'Тель-Авивский порт'],
  ['נמל יפו', 'Jaffa Port', 'порт Яффо'],
  ['נמל קיסריה', 'Caesarea Port', 'порт Кесарии'],
  ['שוק הכרמל', 'Carmel Market', 'рынок Кармель'],
  ['כרם התימנים', 'Kerem HaTeimanim', 'Керем ха-Тейманим'],
  ['שרונה', 'Sarona', 'Сарона'],
  ['פלורנטין', 'Florentin', 'Флорентин'],
  // Tel Aviv's Hatikva Quarter ("שכונת התקווה"), the home of the Avazi restaurants.
  ['התקווה', 'Hatikva', 'ха-Тиква'],
  // The Avazi family's restaurants: alone in prose ("יהודה אווזי", "רשת מסעדות אווזי") the word would otherwise be read literally ("geese").
  ['אווזי', 'Avazi', 'Авази'],
  ['נווה צדק', 'Neve Tzedek', 'Неве-Цедек'],
  ['רוטשילד', 'Rothschild', 'Ротшильд'],
  ['דיזנגוף', 'Dizengoff', 'Дизенгоф'],
  ['באשר', 'Basher', 'Башер'],
  ['עגבניה', 'Agvania', 'Агвания'],
  ['ארמאנני', 'ARMANNI', 'ARMANNI'],
  ['גאטוס', 'GATOS', 'GATOS'],
  ['פיאטו', 'PIATTO', 'PIATTO'],
  ['לוטונט', 'Lotonet', 'Lotonet'],
  ['גבאי', 'Gabay', 'Габай'],
  ['מעלה החמישה', "Ma'ale HaChamisha", 'Маале-ха-Хамиша'],
  ['חוצות המפרץ', 'Hutzot HaMifrats', 'Хуцот ха-Мифрац'],
  ['מול הרים', 'Mul Harim', 'Муль-Харим'],
  // Short forms of chain names, as the prose uses them.
  ['בליקר בייקרי', 'Bleecker Bakery', 'Бликер Бейкери'],
  ['בליקר', 'Bleecker', 'Бликер'],
  ['קפה גרג', 'Café Greg', 'Кафе Грег'],
  ['רוסטרס', 'Roasters', 'Роустерс'],
  ['מקס ברנר', 'Max Brenner', 'Макс Бреннер'],
  ['ביסקוטי', 'Biscotti', 'Бискотти'],
  ['מקסיקנה', 'Mexicana', 'Мексикана'],
  ["פרנג'ליקו", 'Frangelico', 'Франджелико'],
]
// Words and phrases a translator mangles (it keeps a Hebrew loanword as Hebrew, or reads "שדרות" as "Sderot"): rewritten before translation, never required in the result.
const SOFT: readonly (readonly [RegExp, string])[] = [
  [/(?<![\u0590-\u05FF])ה?פרומז['׳]רי(?![\u0590-\u05FF])/g, 'fromagerie'],
  [/שדרות\s+בן[\s־-]גוריון(?![\u0590-\u05FF])/g, 'Ben-Gurion Boulevard'],
  [/שדרות\s+הכוכבים(?![\u0590-\u05FF])/g, 'HaKochavim Boulevard'],
  [/(?<![\u0590-\u05FF])ב?הקריון(?![\u0590-\u05FF])/g, 'HaKaryon'],
  [/(?<![\u0590-\u05FF])ב?קריון(?![\u0590-\u05FF])/g, 'HaKaryon'],
  [/(?<![\u0590-\u05FF])הטיילת(?![\u0590-\u05FF])/g, 'the Promenade'],
  [/פינת\s+האהבה(?![\u0590-\u05FF])/g, 'Love Corner'],
]
const accent = (s: string) => s.replace(/\bCafe\b/g, 'Café')
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

let cached: ProtectedName[] | null = null
/** Every name the translator must leave alone, longest first (so "אצה - סושי בר" is taken before "אצה"). */
export function protectedNames(): ProtectedName[] {
  if (cached) return cached
  const out = new Map<string, ProtectedName>()
  const add = (he: string, to: Record<BrandLang, string>) => { const k = norm(he); if (k.length >= 3 && !out.has(k)) out.set(k, { he: k, to }) }
  for (const [he, to] of OFFICIAL_BRAND_NAMES) {
    add(he, to)
    // Raayonit prints "אצה - סושי בר" as "אצה סושי בר" in prose.
    if (/\s[-–]\s/.test(he)) add(he.replace(/\s[-–]\s/, ' '), to)
  }
  for (const he of Object.keys(ISRAEL_CITY_COORDS)) add(he, { en: cityName(he, 'en'), ru: cityName(he, 'ru'), fr: cityName(he, 'fr'), es: cityName(he, 'es') })
  for (const [he, en, ru] of LANDMARKS) add(he, { en, ru, fr: accent(en), es: accent(en) })
  cached = [...out.values()].sort((a, b) => b.he.length - a.he.length)
  return cached
}

const H = '\\u0590-\\u05FF'
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A name starts a Hebrew word, optionally after the one-letter prefixes (ב, ל, מ, ה, ו, ש, כ), and ends it.
const alternation = (names: readonly ProtectedName[]) => names.map((n) => escape(n.he).replace(/ /g, '\\s+')).join('|')

export interface Protected { text: string; /** The names the translation must contain. */ required: string[]; /** A name's other accepted form: a Russian text may keep the brand in its Latin spelling. */ alternates?: Record<string, string>; unmapped: string[] }

/**
 * A Hebrew word with a geresh (חנל'ה, ג'אפן) is often a name no list knows, but just as often a loanword (סנדוויצ'ים, גאדג'טים) that should be translated.
 * Only one in a name position is kept in Hebrew: right after "מסעדת", "קפה", "רשת", "מלון", "ספא", "מאפיית" or an opening quote.
 */
const GERESH_WORD = /[\u0590-\u05FF]+['׳][\u0590-\u05FF]+/g
const NAME_LEAD = /(?:^|[\s"“(])(?:מסעדת|מסעדה|רשת|מלון|בית קפה|קפה|ספא|מאפיית|פיצריית|"|“)\s*$/
/** Every geresh word in `text` (candidates to add to the glossary), name position or not. */
export function gereshCandidates(text: string): string[] {
  return [...new Set(text.match(GERESH_WORD) ?? [])]
}

/** `text` with every known name written in `lang`'s official spelling, and the list of names the translation must contain. */
export function protect(text: string, lang: BrandLang = 'en', names: readonly ProtectedName[] = protectedNames()): Protected {
  const required: string[] = []
  const alternates: Record<string, string> = {}
  const unmapped: string[] = []
  let out = text
  for (const [re, to] of SOFT) out = out.replace(re, to)
  if (names.length > 0) {
    const re = new RegExp(`(?<![${H}])([בלמהושכ]?)(${alternation(names)})(?![${H}])`, 'g')
    const byHe = new Map(names.map((n) => [n.he.replace(/\s+/g, ' '), n]))
    out = out.replace(re, (m, prefix: string, name: string) => {
      const entry = byHe.get(name.replace(/\s+/g, ' '))
      if (!entry) return m
      const to = entry.to[lang]
      if (!required.includes(to)) required.push(to)
      if (lang === 'ru' && entry.to.en !== to && /[A-Za-z]{3}/.test(entry.to.en)) alternates[to] = entry.to.en
      return `${prefix ? `${prefix}-` : ''}${to}`
    })
  }
  for (const word of out.match(GERESH_WORD) ?? []) {
    const at = out.indexOf(word)
    if (/[\u0590-\u05FF]/.test(out.slice(at - 1, at)) || !NAME_LEAD.test(out.slice(Math.max(0, at - 14), at))) continue
    if (!unmapped.includes(word)) unmapped.push(word)
    required.push(word)
  }
  return { text: out, required, alternates, unmapped }
}

// A name may be declined, re-cased, quoted or accented by the language (Russian "в Нетании", «Паула», French "Jérusalem"), so a name counts as present when
// its folded text (no accents, quotes or hyphens, one case) or, for a long name, its stem is.
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ё/g, 'е').replace(/['’‘\-–—]/g, '').replace(/[«»"“”„.,:;!?()]/g, ' ').replace(/\s+/g, ' ').trim()
/** Edit distance, capped: enough to tell "Atsa Sushi Bar" from "Atza Sushi Bar". */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!; row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length]!
}
/** A name that came back spelled a letter or two differently (a translator's own transliteration) as the same number of words. */
function nearlyPresent(text: string, wanted: string): boolean {
  if (wanted.length < 6) return false
  const words = text.split(' ')
  const n = wanted.split(' ').length
  const allowed = Math.max(1, Math.floor(wanted.length / 6))
  for (let i = 0; i + n <= words.length; i++) if (distance(words.slice(i, i + n).join(' '), wanted) <= allowed) return true
  return false
}
const present = (translated: string, name: string): boolean => {
  if (translated.includes(name)) return true
  const text = fold(translated)
  const wanted = fold(name)
  if (text.includes(wanted)) return true
  // A Cyrillic name is declined by its ending (Хайфа / Хайфе / Хайфы); a long Latin one may lose a letter or two (Jerusalem / Jerusalén).
  if (/[\u0400-\u04FF]/.test(wanted)) return (wanted.length >= 4 && text.includes(wanted.slice(0, wanted.length - 1))) || nearlyPresent(text, wanted)
  return (wanted.length >= 6 && text.includes(wanted.slice(0, wanted.length - 2))) || nearlyPresent(text, wanted)
}

/** The translation when it contains every protected name; null otherwise. */
export function verify(translated: string, p: Pick<Protected, 'required' | 'alternates'>): string | null {
  return translated.trim() && p.required.every((n) => present(translated, n) || (!!p.alternates?.[n] && present(translated, p.alternates[n]!))) ? translated : null
}

/** A translator that protects names for its four target languages; other targets pass through. A result missing a name is '' (the page falls back to Hebrew). */
export function protectedTranslator(base: Translator, report?: { unmapped: Set<string>; failed: { lang: string; text: string }[] }): Translator {
  return {
    detect: (text) => base.detect(text),
    async translate(texts, targetLang, sourceLang) {
      if (!(PROTECT_LANGS as readonly string[]).includes(targetLang) || sourceLang !== 'he') return base.translate(texts, targetLang, sourceLang)
      const prepared = texts.map((t) => protect(t, targetLang as BrandLang))
      for (const p of prepared) for (const w of p.unmapped) report?.unmapped.add(w)
      const results = await base.translate(prepared.map((p) => p.text), targetLang, sourceLang)
      const checked = results.map((r, i) => verify(r, prepared[i]!))
      // A result that lost a name is tried once more a sentence at a time (a name in a short sentence survives where it did not in a long paragraph) before the language is dropped.
      for (let i = 0; i < checked.length; i++) {
        if (checked[i] !== null) continue
        const sentences = prepared[i]!.text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean)
        if (sentences.length < 2) continue
        try {
          const again = await base.translate(sentences, targetLang, sourceLang)
          checked[i] = verify(again.map((x) => x.trim()).join(' '), prepared[i]!)
        } catch { /* the language stays dropped */ }
      }
      return checked.map((ok, i) => {
        if (ok === null) report?.failed.push({ lang: targetLang, text: texts[i]!.slice(0, 60) })
        return ok ?? ''
      })
    },
  }
}
