// Israeli street names, street types and acronyms in English / Russian, and the quote clean-up that keeps a Hebrew acronym (אצ״ל) and a
// stray ASCII quote out of every language. Pure data and string helpers with no imports, so the place-name dictionary, the branch
// localizer (raayonitBranchText.ts), the catalogue sync and the shared offer parser all use the same rules.

type Pair = readonly [string, string] // [English, Russian]; French and Spanish use the English spelling

/** The quote and geresh characters a Hebrew acronym is typed with. */
const QUOTES = /["״”“'׳’‘`]/g
/** The lookup key of a Hebrew street: no quotes, hyphens or maqaf, one space between words. */
export const streetKey = (s: string): string => s.replace(QUOTES, '').replace(/[־\-–]/g, ' ').replace(/\s+/g, ' ').trim()

/** A straight (or curly) double quote between two Hebrew letters is the gershayim of an acronym: אצ"ל -> אצ״ל. Apostrophes are left as typed (ז'בוטינסקי). */
export function hebrewQuotes(text: string): string {
  return text.replace(/(?<=[א-ת])["”“](?=[א-ת])/g, '״')
}

/** Famous streets and acronyms, by their Hebrew name without quotes. */
const STREETS: Record<string, Pair> = {
  'אצל': ['Etzel', 'Эцель'], 'זבוטינסקי': ['Jabotinsky', 'Жаботинский'], 'בן גוריון': ['Ben-Gurion', 'Бен-Гурион'], 'דיזנגוף': ['Dizengoff', 'Дизенгоф'], 'דיזינגוף': ['Dizengoff', 'Дизенгоф'],
  'אבן גבירול': ['Ibn Gabirol', 'Ибн-Габироль'], 'רוטשילד': ['Rothschild', 'Ротшильд'], 'הרצל': ['Herzl', 'Герцль'], 'אלנבי': ['Allenby', 'Алленби'], 'ביאליק': ['Bialik', 'Бялик'],
  'ויצמן': ['Weizmann', 'Вайцман'], 'סוקולוב': ['Sokolov', 'Соколов'], 'ארלוזורוב': ['Arlozorov', 'Арлозоров'], 'שינקין': ['Shenkin', 'Шенкин'], 'בן יהודה': ['Ben Yehuda', 'Бен-Иегуда'],
  'יהודה הלוי': ['Yehuda HaLevi', 'Иегуда ха-Леви'], 'המלך ג׳ורג׳': ['King George', 'Кинг-Джордж'], 'המלך גורג': ['King George', 'Кинг-Джордж'], 'המלך ג\'ורג\'': ['King George', 'Кинг-Джордж'],
  'הירקון': ['HaYarkon', 'ха-Яркон'], 'הנביאים': ['HaNeviim', 'ха-Невиим'], 'מנחם בגין': ['Menachem Begin', 'Менахем Бегин'], 'בגין': ['Begin', 'Бегин'], 'העצמאות': ['HaAtzmaut', 'ха-Ацмаут'],
  'קרליבך': ['Carlebach', 'Карлебах'], 'לבונטין': ['Levontin', 'Левонтин'], 'נחלת בנימין': ['Nahalat Binyamin', 'Нахалат-Биньямин'], 'הנמל': ['HaNamal', 'ха-Намаль'],
  'החרושת': ['HaCharoshet', 'ха-Харошет'], 'האצל': ['Etzel', 'Эцель'], 'רבין': ['Rabin', 'Рабин'], 'נורדאו': ['Nordau', 'Нордау'], 'בלפור': ['Balfour', 'Бальфур'], 'סירקין': ['Sirkin', 'Сиркин'],
}
export const streetPair = (hebrew: string): Pair | undefined => STREETS[streetKey(hebrew)]

type Kind = 'st' | 'blvd' | 'road' | 'square' | 'alley' | 'path' | 'ascent'
/** A street-type word before the name, in each language. */
const TYPES: Record<string, Kind> = { 'רחוב': 'st', 'רח': 'st', 'שדרות': 'blvd', 'שדרת': 'blvd', 'שד': 'blvd', 'דרך': 'road', 'כיכר': 'square', 'סמטת': 'alley', 'שביל': 'path', 'מעלה': 'ascent' }
export const STREET_TYPE_WORDS: Record<Kind, { en: string; ru: string; fr: string; es: string }> = {
  st: { en: 'St', ru: 'ул.', fr: 'rue', es: 'Calle' }, blvd: { en: 'Blvd', ru: 'бул.', fr: 'boulevard', es: 'Avenida' }, road: { en: 'Rd', ru: 'ш.', fr: 'route', es: 'Ruta' },
  square: { en: 'Sq', ru: 'пл.', fr: 'place', es: 'Plaza' }, alley: { en: 'Alley', ru: 'пер.', fr: 'passage', es: 'Callejón' }, path: { en: 'Path', ru: 'тропа', fr: 'sentier', es: 'Sendero' }, ascent: { en: 'Ascent', ru: 'подъём', fr: 'montée', es: 'Subida' },
}

/** "שדרות רוטשילד" -> { kind: 'blvd', name: 'רוטשילד' }; a street with no type word is a plain street. */
export function splitStreetType(street: string): { kind: Kind; name: string } {
  const words = street.replace(/\./g, '').split(/\s+/).filter(Boolean)
  const kind = words[0] ? TYPES[words[0]] : undefined
  return kind ? { kind, name: words.slice(1).join(' ') } : { kind: 'st', name: words.join(' ') }
}

/** A house-number letter in Latin: 2א -> 2A. */
const HOUSE_LETTERS: Record<string, string> = { 'א': 'A', 'ב': 'B', 'ג': 'C', 'ד': 'D', 'ה': 'E', 'ו': 'F' }
export const houseLatin = (num: string): string => num.replace(/[א-ו]/g, (c) => HOUSE_LETTERS[c] ?? c)
/** "2 א'" / "2 א" at the end of an address part is the house number 2א (one number, not a number and a stray letter). */
export const joinHouseLetter = (part: string): string => part.replace(/(\d+)\s+([א-ו])['׳]?$/, '$1$2')

/** A house number: 54, 12א, 10-12, 3/5. */
export const HOUSE_NUMBER = /^\d+[א-ת]?(?:[-/]\d+[א-ת]?)?$/
/** A first word that makes a part a venue (mall, hotel, complex) and not a street with a number. */
export const VENUE_WORD = /^(?:קניון|מתחם|מרכז|מלון|חוצות|פארק|בית|נמל|מגדל|מגדלי|סנטר|גן|קריית|קרית|מפלס|קומה|טיילת|כפר|קיבוץ|מושב)$/

/** Cleans a Latin-letter string: the machine transliterations that carried a straight quote (Atz"l) and any quote left inside a word. */
export function cleanLatin(text: string): string {
  return text
    .replace(/\bAtz['"׳״]?l\b/gi, 'Etzel')
    .replace(/\bZ['"׳]abotinsky\b/gi, 'Jabotinsky')
    .replace(/(?<=[A-Za-z])["״”“](?=[A-Za-z])/g, '')
    .replace(/["״”“]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
