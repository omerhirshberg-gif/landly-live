// A venue's description is the paragraph Raayonit prints under its name in the detail pane (SupplierVoucherInfo.asp, the grey `<td style="color:#777;">`
// beside the logo). It is kept exactly as Raayonit wrote it, one text per branch row, and never mixed with the terms (the "הערות" box). Pure and shared
// by the sync, the DEV backfill script, the web page and the Expo app.

/** The pane's description as text: entities decoded, a <br> is a line break, spaces collapsed within a line, never shortened. */
export function cleanDescription(text: string): string {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

/**
 * Where a chain's descriptions are shown. Every branch row carries the exact text Raayonit printed for it:
 *  - rows that print nothing are ignored; a text printed by a strict majority (> 50%) of the rows that print one is the business's description (`description`),
 *    shown once, and only the outlier rows keep their own text (`notes[i]`) (4Chef: the chain text once, the Tel Aviv store's paragraph on that branch only);
 *  - with no strict majority (every row differs, or a tie) each branch keeps its own text and the business has no description of its own;
 *  - a single venue, or every row printing the same text, is the majority case with no outlier.
 * `checked` is false when no branch was read at all (a catalogue built without the detail panes), so nothing is written over what a card already holds.
 */
export function settleDescriptions(branches: readonly { note?: string }[]): { checked: boolean; description: string; notes: string[] } {
  const checked = branches.some((b) => b.note !== undefined)
  const own = branches.map((b) => (b.note ?? '').trim())
  if (!checked) return { checked, description: '', notes: own }
  // Rows that print nothing are ignored. The text printed by a strict majority (> 50%) of the rows that print one is the business's description, shown once;
  // only the rows whose text genuinely differs keep a note of their own. Ties and all-different texts leave the business without a description.
  const printed = own.filter((n) => flat(n))
  const counts = new Map<string, { n: number; text: string }>()
  for (const n of printed) { const k = flat(n); const c = counts.get(k); if (c) c.n++; else counts.set(k, { n: 1, text: n }) }
  const top = [...counts.entries()].sort((x, y) => y[1].n - x[1].n)[0]
  if (top && top[1].n * 2 > printed.length) return { checked, description: top[1].text, notes: own.map((n) => (flat(n) === top[0] ? '' : n)) }
  return { checked, description: '', notes: own }
}

/** A short stable key for a note's text, the same on the server and in the apps (not a secret): the translations of a note are filed under it. */
export function noteKey(text: string): string {
  const s = flat(text)
  let a = 0x811c9dc5
  let b = 5381
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = (Math.imul(b, 33) + c) >>> 0
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`
}

export const NOTE_LANGS = ['en', 'ru', 'fr', 'es'] as const
/** The stored translations of branch notes: note key -> language -> text. `v` is the name-protection version they were made with. */
export type NoteTranslations = Record<string, Partial<Record<(typeof NOTE_LANGS)[number], string>> & { v?: number }>
