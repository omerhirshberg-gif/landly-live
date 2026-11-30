// Redemption terms are a list of short lines (one per condition). Raayonit's own page, a curated override and the sync's per-branch notices can
// all say the same thing in slightly different ways ("טייק-אווי", "טייק - אוויי", a trailing full stop), so the same line used to appear two
// or three times. Pure, no imports: the sync (all five languages), the shared content reader (web and the Expo app) and the DEV cleanup script share it.

/**
 * What two lines must share to count as the same condition: case, niqqud, spaces, hyphens and every punctuation mark are ignored, and a
 * letter typed twice in a row counts once ("אווי" and "אוויי", "Takeaway" and "Takeawway").
 */
export function termKey(line: string): string {
  return line
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[֑-ׇ]/g, '')
    .replace(/[\p{P}\p{S}\s]/gu, '')
    .replace(/(\p{L})\1+/gu, '$1')
}

/** A line without its bullet ("- ", "• ", "* ") and the spaces around it. */
export const stripBullet = (line: string): string => line.replace(/^[\s\-–—•·*]+/, '').replace(/\s+/g, ' ').trim()

/** The lines trimmed of bullets, with empty lines and every repeat (by `termKey`) removed; the first wording of a condition is the one kept. */
export function dedupeTerms(lines: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of lines) {
    const line = stripBullet(raw)
    const key = termKey(line)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(line)
  }
  return out
}

/**
 * A stored terms text (one condition per line, usually "- " bulleted) without repeated lines. Each kept line stays exactly as written, so a
 * free-text paragraph an admin typed keeps its own format; '' when nothing is left, which is what hides the terms block.
 */
export function cleanTermsText(text: string | null | undefined): string {
  if (!text) return ''
  const seen = new Set<string>()
  const kept: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const key = termKey(stripBullet(raw))
    if (!key) { if (kept.length > 0 && kept[kept.length - 1] !== '') kept.push(''); continue }
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(raw.trimEnd())
  }
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop()
  return kept.join('\n').trim()
}
