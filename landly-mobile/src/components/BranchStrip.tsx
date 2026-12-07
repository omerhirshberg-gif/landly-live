import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { branchLine, localizedBranch, localizedNote, type OfferBranch } from '@shared/offers/branches'
import { parsePhones } from '@shared/offers/contact'
import { Linking } from 'react-native'
import AppText from './AppText'
import BranchNavigationSheet, { type BranchTarget } from './BranchNavigationSheet'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'
import useRailStart from '../lib/useRailStart'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// A single brand's branches as a row of cards: the branch's name, its city and street, a kosher tag when it is ("כשר" or "כשר למהדרין"), its phone with a Call action, and a Directions
// action that opens the Waze / Google Maps chooser. Past 8 branches a city filter narrows the row. Web: components/offers/BranchStrip.tsx.
// A branch's own description, as Raayonit wrote it for that branch (shown only when the business's branches differ; one shared text lives in "About the business").
// The whole text is in the card; a long one starts at four lines and opens with Read more.
function BranchNote({ branch }: { branch: OfferBranch }) {
  const { t, lang } = useLang()
  const [open, setOpen] = useState(false)
  const note = localizedNote(branch, lang)
  if (!note.text) return null
  const long = note.text.length > 150
  return (
    <View>
      <AppText autoDir numberOfLines={open || !long ? undefined : 4} style={styles.note}>{note.text}</AppText>
      {long && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={({ pressed }) => [styles.more, pressed && styles.goPressed]}>
          <AppText style={styles.goText}>{t(open ? 'branch_note_less' : 'branch_note_more')}</AppText>
        </Pressable>
      )}
    </View>
  )
}

export default function BranchStrip({ branches, brand, showChannel = false }: { branches: readonly OfferBranch[]; brand: string | null; /** A hotel brand whose branches book differently: each card says how. */ showChannel?: boolean }) {
  const { t, lang, isRtl } = useLang()
  const { width } = useWindowDimensions()
  // Phones swipe a horizontal rail; from 1024pt (desktop web, large tablets) the cards stack in a scrollable column.
  const column = width >= 1024
  const [city, setCity] = useState<string | null>(null)
  const [picked, setPicked] = useState<BranchTarget | null>(null)
  const [pillRef, onPillSize] = useRailStart<ScrollView>()
  const [cardRef, onCardSize] = useRailStart<ScrollView>(city)
  const cities = useMemo(() => {
    const seen = new Map<string, string>()
    for (const b of branches) if (b.city && !seen.has(b.city)) seen.set(b.city, localizedBranch(b, lang).city || b.city)
    return [...seen]
  }, [branches, lang])
  const shown = city ? branches.filter((b) => b.city === city) : branches
  return (
    <View style={styles.wrap}>
      {branches.length > 8 && cities.length > 1 && (
        <ScrollView ref={pillRef} onContentSizeChange={onPillSize} horizontal showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} contentContainerStyle={styles.pills}>
          {[[null, t('branch_all_cities')] as const, ...cities].map(([key, label]) => (
            <Pressable key={key ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: city === key }} onPress={() => setCity(key)} style={[styles.pill, city === key && styles.pillOn]}>
              <AppText style={[styles.pillText, city === key && styles.pillTextOn]}>{label}</AppText>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {shown.length === 0 ? (
        <AppText style={styles.empty}>{t('branch_no_results')}</AppText>
      ) : (
        <ScrollView ref={cardRef} onContentSizeChange={onCardSize} horizontal={!column} nestedScrollEnabled style={column ? styles.columnScroll : undefined} showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} contentContainerStyle={column ? styles.column : styles.rail}>
          {shown.map((b, i) => {
            const text = localizedBranch(b, lang)
            const phones = parsePhones(b.phone).slice(0, 3)
            const phone = phones[0] ?? null
            return (
              <View key={`${b.name}-${i}`} style={[styles.card, styles.accent, column && styles.cardColumn]}>
                <AppText autoDir={lang === 'he'} ltr={lang !== 'he'} numberOfLines={2} style={styles.name}>{text.name}</AppText>
                <AppText autoDir={lang === 'he'} ltr={lang !== 'he'} numberOfLines={2} style={styles.where}>{[text.address, text.city && !text.address.includes(text.city) ? text.city : ''].filter(Boolean).join(', ')}</AppText>
                <BranchNote branch={b} />
                {showChannel && b.bookingChannel && (
                  <View style={styles.channel}>
                    <LineIcon name={b.bookingChannel === 'direct' ? 'building' : 'phoneCall'} size={13} color={colors.brand} strokeWidth={1.75} />
                    <AppText style={styles.channelText}>{t(b.bookingChannel === 'direct' ? 'branch_book_direct' : 'branch_book_raayonit')}</AppText>
                  </View>
                )}
                {b.kosher && <AppText style={styles.kosher}>{t(b.kosherLevel === 'mehadrin' ? 'branch_kosher_mehadrin' : 'branch_kosher')}</AppText>}
                {phones.map((p) => <AppText key={p.href} ltr style={styles.phone}>{p.display}</AppText>)}
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`${t('branch_directions')}: ${text.name}`} onPress={() => setPicked({ label: branchLine(b, lang), name: branchLine(b, 'he'), brand })} style={({ pressed }) => [styles.go, pressed && styles.goPressed]}>
                    <LineIcon name="navigation" size={14} color={colors.brand} strokeWidth={2} />
                    <AppText style={styles.goText}>{t('branch_directions')}</AppText>
                  </Pressable>
                  {phone && (
                    <Pressable accessibilityRole="link" accessibilityLabel={`${t('branch_call')}: ${text.name} ${phone.display}`} onPress={() => Linking.openURL(phone.href).catch(() => {})} style={({ pressed }) => [styles.go, pressed && styles.goPressed]}>
                      <LineIcon name="call" size={14} color={colors.brand} strokeWidth={2} />
                      <AppText style={styles.goText}>{t('branch_call')}</AppText>
                    </Pressable>
                  )}
                </View>
              </View>
            )
          })}
        </ScrollView>
      )}
      <BranchNavigationSheet branch={picked} onClose={() => setPicked(null)} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  pills: { flexDirection: 'row', gap: 8, minWidth: '100%' },
  pill: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  pillOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  pillText: { fontSize: 13, fontWeight: '600', color: colors.textStrong },
  pillTextOn: { color: '#FFFFFF' },
  // Every card in the row takes the tallest one's height (stretch); its Directions / Call row sits at its foot (space-between, actions last).
  rail: { flexDirection: 'row', alignItems: 'stretch', gap: 10, paddingVertical: 2, minWidth: '100%' },
  columnScroll: { maxHeight: 420 },
  column: { gap: 10, paddingVertical: 2 },
  cardColumn: { width: '100%', minHeight: 0 },
  card: { width: 232, minHeight: 132, justifyContent: 'space-between', gap: 6, padding: 14, paddingBottom: 14, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  // The accent stripe sits at the card's start edge: logical, since a physical left/right border is mirrored by the root's `direction: rtl` on iOS.
  accent: { borderStartWidth: 4, borderStartColor: colors.brand },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.textStrong },
  where: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  note: { fontSize: 13, lineHeight: 20, color: colors.body },
  more: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  channel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  channelText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.brand },
  kosher: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '700', color: colors.textStrong, backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  phone: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.textStrong },
  actions: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', gap: 16 },
  go: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, ...webOnly({ cursor: 'pointer' }) },
  goPressed: { opacity: 0.6 },
  goText: { fontSize: 13, fontWeight: '700', color: colors.brand },
  empty: { fontSize: 14, color: colors.textMuted },
})
