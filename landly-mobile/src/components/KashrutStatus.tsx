import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native'
import { kashrutCardLine, kashrutHeaderRow, kashrutRowText, kashrutSummary, type KashrutPart } from '@shared/offers/kosher'
import { isolateLtr } from '@shared/home/superShowcase'
import { useLang } from '../i18n/LangProvider'
import type { TranslationKey } from '@shared/i18n/translations'
import { colors } from '../theme'
import AppText from './AppText'
import LineIcon from './LineIcon'

type KashrutOffer = { kosherBranchCount?: number; mehadrinBranchCount?: number; branches?: readonly unknown[] }

// A sentence's numbers stay left-to-right inside any language: an LTR isolate plus `writingDirection: 'ltr'`. Its spaces don't break, so a
// long row wraps only between whole segments.
function Parts({ parts }: { parts: KashrutPart[] }) {
  return <>{parts.map((p, i) => ('num' in p ? <Text key={i} style={styles.num}>{isolateLtr(String(p.num))}</Text> : p.text.replace(/ /g, '\u00a0')))}</>
}
const plain = (parts: KashrutPart[]) => parts.map((p) => ('num' in p ? String(p.num) : p.text)).join('')

/**
 * The offer header's kashrut block, between the card it accepts and the description: a soft emerald surface, flush with the title's start edge,
 * holding ONE wrapping row: a 16pt badge-check, the levels in bold (mehadrin first) with their counts, and a muted tail ("· in all 48 branches",
 * "· of 30 branches"). Nothing for a business with no kosher branch. `inline` drops the surface: the same row as one of the chain header's
 * metadata lines (icon, then text, flush with the lines above and below it). Web: components/offers/KashrutStatus.tsx.
 */
export function KashrutStatus({ offer, inline = false, oneLine = false, style }: { offer: KashrutOffer; inline?: boolean; /** The offer header: 13pt, so the whole line fits one line on a phone. */ oneLine?: boolean; style?: StyleProp<ViewStyle> }) {
  const { t } = useLang()
  const s = kashrutSummary(offer)
  if (!s) return null
  const row = kashrutHeaderRow(s, t)
  return (
    <View style={[inline ? styles.inline : styles.status, style]} accessible accessibilityLabel={kashrutRowText(row)}>
      <LineIcon name="badgeCheck" size={16} color={colors.kosher} strokeWidth={1.75} style={styles.statusIcon} />
      <AppText style={[inline ? styles.rowInline : styles.row, oneLine && styles.rowOneLine]}>
        {row.items.map((item, i) => (
          <Text key={i}>
            {i > 0 && <Text style={styles.dot}>{'\u00a0· '}</Text>}
            <Text style={styles.level}><Parts parts={item.label.parts} /></Text>
            {item.count && <Text style={styles.muted}>{'\u00a0'}<Parts parts={item.count.parts} /></Text>}
          </Text>
        ))}
        {row.tail && <Text style={styles.muted}><Text style={styles.dot}>{'\u00a0· '}</Text><Parts parts={row.tail.parts} /></Text>}
      </AppText>
    </View>
  )
}

/** The card line as plain text (for a card's spoken label), or null. */
export function kashrutCardText(offer: KashrutOffer, t: (key: TranslationKey) => string): string | null {
  const s = kashrutSummary(offer)
  return s ? plain(kashrutCardLine(s, t).parts) : null
}

/**
 * A business card's one kashrut line: "Kosher Mehadrin", "Kosher" or "Kosher in 4 of 7". Nothing when no branch is kosher, unless `reserve`
 * keeps its 16pt slot (scaled with Dynamic Type) empty, so every card in a row or grid is the same height (ChainTile).
 */
export function KashrutLine({ offer, reserve = false }: { offer: KashrutOffer; reserve?: boolean }) {
  const { t } = useLang()
  const { fontScale } = useWindowDimensions()
  const s = kashrutSummary(offer)
  if (!s) return reserve ? <View style={[styles.line, { height: 16 * fontScale }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null
  const line = kashrutCardLine(s, t)
  return (
    <View style={[styles.line, { height: 16 * fontScale }]} accessible accessibilityLabel={plain(line.parts)}>
      <LineIcon name="badgeCheck" size={13} color={colors.kosher} strokeWidth={1.75} />
      <AppText numberOfLines={1} style={styles.lineText}><Parts parts={line.parts} /></AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  // emerald-200 at 80% hairline, emerald-50 at 50% fill (web: rounded-lg border-emerald-200/80 bg-emerald-50/50 px-3 py-2 my-2.5).
  status: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginVertical: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderCurve: 'continuous', borderWidth: 1, borderColor: 'rgba(167, 243, 208, 0.8)', backgroundColor: 'rgba(236, 253, 245, 0.5)' },
  inline: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  statusIcon: { marginTop: 2 },
  // 13pt on a phone keeps the longest row ("Kosher Mehadrin (7 branches) · Kosher (1 branch)") on one line; a narrower one wraps between whole segments.
  row: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 20 },
  // Inline, the row hugs its text (a parent may centre it) and wraps only at the frame's edge; at 14pt like the header's other icon rows.
  rowInline: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto', minWidth: 0, fontSize: 14, lineHeight: 20 },
  rowOneLine: { fontSize: 13, lineHeight: 18 },
  level: { fontWeight: '700', color: colors.kosher },
  muted: { fontWeight: '500', color: colors.body },
  dot: { color: colors.textFaint },
  num: { writingDirection: 'ltr' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  lineText: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.kosher },
})
