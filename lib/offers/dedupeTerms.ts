// Redemption terms are a list of short lines (one per condition). Raayonit's own page, a curated override and the sync's per-branch notices can
// all say the same thing in slightly different ways ("טייק-אווי", "טייק - אוויי", a trailing full stop), so the same line used to appear two
// or three times. Pure, no imports: the sync (all five languages), the shared content reader (web and the Expo app) and the DEV cleanup script share it.

// The same condition worded with a different noun for the voucher: Raayonit's "תו" reaches the machine translations as "voucher" on one line and
// "token" on the next (and Raayonit itself writes "התו" on one line and "השובר" on another), so one condition read as two. Folded to one word for comparison only (the kept wording is never changed). French
// "bon" also means "good", which is why only "jeton" is folded onto it and not the other way round.
const VOUCHER_SYNONYMS: readonly [RegExp, string][] = [
  [/(?<!\p{L})(?:voucher|token|coupon|cup[oó]n)(?:es|s)?(?!\p{L})/gu, 'voucher'],
  [/(?<!\p{L})jetons?(?!\p{L})/gu, 'bon'],
  // Hebrew: "התו" and "השובר" are the same voucher (Raayonit writes both); "תווים" (plural) and other words are left alone.
  [/(?<!\p{L})ה?(?:שובר|תו)(?!\p{L})/gu, 'תו'],
  [/(?<!\p{L})(?:ваучер|токен|купон)\p{L}*/gu, 'ваучер'],
]
// A determiner opening the line ("The voucher…" / "Voucher…", "Данный токен…" / "Токен…") changes nothing about the condition.
const LEADING_DETERMINER = /^(?:the|this|ce|cet|cette|le|la|l'|el|este|esta|данный|данная|этот|эта)\s+/u

/**
 * What two lines must share to count as the same condition: case, niqqud, spaces, hyphens and every punctuation mark are ignored, a
 * letter typed twice in a row counts once ("אווי" and "אוויי", "Takeaway" and "Takeawway"), the voucher's name is one word in every language
 * ("voucher" / "token") and an opening determiner is dropped.
 */
export function termKey(line: string): string {
  let text = line.normalize('NFKC').toLocaleLowerCase().replace(/[֑-ׇ]/g, '').replace(/^[\s\-–—•·*]+/, '').trim()
  for (const [pattern, word] of VOUCHER_SYNONYMS) text = text.replace(pattern, word)
  return text
    .replace(LEADING_DETERMINER, '')
    .replace(/[\p{P}\p{S}\s]/gu, '')
    .replace(/(\p{L})\1+/gu, '$1')
}

// Raayonit's notes box sometimes holds two conditions on one line, joined by an inline bullet: "…ולמשלוחים. - התו אינו תקף…". A dash bullet
// counts only after a sentence ends (. ! ? ; …, or one of them before a closing bracket or quote) and only between two real clauses (3+ words
// each), so a range ("Sun - Thu", "10 - 20"), an abbreviation and anything written without spaces ("08-6430353", "10-20%", "Tel-Aviv", "24/7")
// are never split. A dot bullet (" • ", " · ") needs no full stop before it, but still sits between two clauses.
const INLINE_BULLET = /(?<=[.!?;…][)\]"'״”’]?)\s+[-–—*]\s+|\s+[•·]\s+/gu
const clauseWords = (text: string): number => text.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length

/** One stored line as the conditions it holds: split at inline bullets between whole clauses (and at line breaks), each piece trimmed. */
export function splitTermLine(line: string): string[] {
  const pieces: string[] = []
  for (const row of line.split(/\r?\n/)) {
    let start = 0
    for (const match of row.matchAll(INLINE_BULLET)) {
      const at = match.index!
      const before = row.slice(start, at)
      const after = row.slice(at + match[0].length)
      if (clauseWords(before) >= 3 && clauseWords(after) >= 3) {
        pieces.push(before)
        start = at + match[0].length
      }
    }
    pieces.push(row.slice(start))
  }
  return pieces.map((piece) => piece.trim()).filter(Boolean)
}

/** A line without its bullet ("- ", "• ", "* ") and the spaces around it. */
export const stripBullet = (line: string): string => line.replace(/^[\s\-–—•·*]+/, '').replace(/\s+/g, ' ').trim()

/**
 * The lines trimmed of bullets, each condition on its own line (a line holding two, joined by an inline bullet, is split: `splitTermLine`),
 * with empty lines and every repeat (by `termKey`) removed; the first wording of a condition is the one kept.
 */
export function dedupeTerms(lines: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of lines) {
    for (const piece of splitTermLine(raw)) {
      const line = stripBullet(piece)
      const key = termKey(line)
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(line)
    }
  }
  return out
}

type TermRow = { blank: true } | { blank: false; line: string; key: string }

/**
 * A stored text as rows: a blank line stays a blank row; any other line becomes one row per condition it holds. A line that is split keeps its
 * own bullet on every piece ("- " when it had none), a line that is not stays exactly as written.
 */
function termRows(text: string): TermRow[] {
  const rows: TermRow[] = []
  for (const raw of text.split(/\r?\n/)) {
    const pieces = splitTermLine(raw)
    if (pieces.length === 0 || !termKey(stripBullet(raw))) { rows.push({ blank: true }); continue }
    if (pieces.length === 1) { rows.push({ blank: false, line: raw.trimEnd(), key: termKey(stripBullet(raw)) }); continue }
    const bullet = raw.match(/^\s*[-–—•·*]\s*/)?.[0].trim() || '-'
    for (const piece of pieces) {
      const body = stripBullet(piece)
      if (termKey(body)) rows.push({ blank: false, line: `${bullet} ${body}`, key: termKey(body) })
    }
  }
  return rows
}

/**
 * A stored terms text (one condition per line, usually "- " bulleted) with every condition on its own line and no repeats. Each kept line stays
 * exactly as written (a free-text paragraph an admin typed keeps its own format) unless it held two conditions, which then become two bulleted
 * lines; '' when nothing is left, which is what hides the terms block.
 *
 * `source` is the text a translation was made from. A machine translation can word one condition two ways ("voucher" and "token", or with
 * and without "Данный"), so its own repeats aren't always visible; when it holds as many conditions as its source, it drops the ones the source
 * repeats, by position, before its own repeats are removed.
 */
export function cleanTermsText(text: string | null | undefined, source?: string | null): string {
  if (!text) return ''
  let rows = termRows(text)
  if (source) {
    const sourceItems = termRows(source).filter((r): r is Extract<TermRow, { blank: false }> => !r.blank)
    const items = rows.filter((r) => !r.blank)
    if (sourceItems.length === items.length) {
      const seenSource = new Set<string>()
      const repeat = new Set<TermRow>()
      sourceItems.forEach((r, i) => {
        if (seenSource.has(r.key)) repeat.add(items[i]!)
        seenSource.add(r.key)
      })
      rows = rows.filter((r) => !repeat.has(r))
    }
  }
  const seen = new Set<string>()
  const kept: string[] = []
  for (const row of rows) {
    if (row.blank) { if (kept.length > 0 && kept[kept.length - 1] !== '') kept.push(''); continue }
    if (seen.has(row.key)) continue
    seen.add(row.key)
    kept.push(row.line)
  }
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop()
  return kept.join('\n').trim()
}
