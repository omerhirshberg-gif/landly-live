import { useState } from 'react'
import { Keyboard, Pressable, StyleSheet, View } from 'react-native'
import { toggleRaayonitCategory } from '@shared/offers/discoverTab'
import { KASHRUT_FILTERS, kashrutOffered, type KashrutFilter } from '@shared/offers/kosher'
import type { RaayonitCategoryId } from '@shared/offers/raayonitCategories'
import { REDEMPTION_MODE_FILTERS, REDEMPTION_MODE_LABEL_KEYS, type RedemptionModeFilter } from '@shared/offers/raayonitRegions'
import type { LocationFilter } from '@shared/perks/locationFilter'
import LocationSheet from './LocationSheet'
import AppText from './AppText'
import DirectionalIcon from './DirectionalIcon'
import LineIcon from './LineIcon'
import SwipeSheet, { SheetScrollView } from './SwipeSheet'
import { useLang } from '../i18n/LangProvider'
import { tick } from '../lib/haptics'
import { webOnly } from '../lib/webStyles'
import { colors, radius } from '../theme'

export interface RaayonitFilterValues {
  /** The picked categories: a venue in any of them is listed (OR); [] is every category. */
  categories: RaayonitCategoryId[]
  /** Redemption mode: everything, redeemed in the branches, or online. */
  mode: RedemptionModeFilter
  /** Kashrut: everything, any kosher branch (mehadrin and partial chains included), or any mehadrin branch. */
  kashrut: KashrutFilter
}
export const NO_RAAYONIT_FILTERS: RaayonitFilterValues = { categories: [], mode: 'all', kashrut: 'all' }
/** The Filter button's badge: each picked category counts, then Redemption mode and Kashrut. */
export const raayonitFilterCount = (v: RaayonitFilterValues): number => v.categories.length + Number(v.mode !== 'all') + Number(v.kashrut !== 'all')
/** The ids Kashrut is decided for: the picked categories, or the whole directory. */
export const kashrutSubjects = (categories: readonly RaayonitCategoryId[]): (RaayonitCategoryId | 'all')[] => (categories.length > 0 ? [...categories] : ['all'])
/** Each kashrut option's label; "Kosher" carries a second line saying it includes mehadrin. */
export const KASHRUT_FILTER_LABEL_KEYS = { all: 'filter_kashrut_all', kosher: 'branch_kosher', mehadrin: 'branch_kosher_mehadrin' } as const
/** Which group a button holds: the Filter button has the categories, the Location button the regions. */
export type RaayonitFilterMode = 'category' | 'region'

// The Raayonit hub's "Filter" button (web: the same control in components/raayonit/RaayonitFilterMenu.tsx): a rounded button with a sliders
// glyph and a count badge, beside the search field. It opens one bottom sheet with Redemption mode, Kashrut and Category. The picks are a draft until "Apply"; "Reset" clears the draft.
export default function RaayonitFilterSheet({
  values,
  onApply,
  categories,
  mode = 'category',
  location = null,
  onLocationApply,
  kashrutScopes,
}: {
  values: RaayonitFilterValues
  onApply: (next: RaayonitFilterValues) => void
  categories: { id: RaayonitCategoryId; label: string }[]
  /** The categories (and 'all') that have a kosher venue: Kashrut shows only for them. Omitted, it always shows. */
  kashrutScopes?: ReadonlySet<RaayonitCategoryId | 'all'>
  mode?: RaayonitFilterMode
  /** Location button only: the applied place and where Apply commits it (the shared location filter, same sheet as Home and Perks). */
  location?: LocationFilter | null
  onLocationApply?: (next: LocationFilter | null) => void
}) {
  const { t } = useLang()
  const label = t(mode === 'region' ? 'raayonit_location_btn' : 'raayonit_filter_btn')
  const [open, setOpen] = useState(false)
  // Each opening mounts the sheet afresh, so its draft starts from what is applied.
  const [session, setSession] = useState(0)
  const count = mode === 'region' ? Number(!!location) : raayonitFilterCount(values)
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}${count > 0 ? ` (${count})` : ''}`}
        accessibilityState={{ expanded: open }}
        onPress={() => { Keyboard.dismiss(); setSession((n) => n + 1); setOpen(true) }}
        style={({ pressed }) => [styles.trigger, count > 0 && styles.triggerOn, pressed && styles.pressed]}
      >
        <LineIcon name={mode === 'region' ? 'pin' : 'sliders'} size={16} color={count > 0 ? colors.brand : colors.textStrong} strokeWidth={1.75} />
        <AppText style={[styles.triggerLabel, count > 0 && styles.triggerLabelOn]}>{label}</AppText>
        {count > 0 && <View style={styles.badge}><AppText ltr style={styles.badgeText}>{String(count)}</AppText></View>}
      </Pressable>
      {mode === 'region'
        ? <LocationSheet key={session} visible={open} filter={location} onApply={(next) => onLocationApply?.(next)} onClose={() => setOpen(false)} />
        : <SheetModal key={session} visible={open} values={values} onApply={onApply} categories={categories} kashrutScopes={kashrutScopes} onClose={() => setOpen(false)} />}
    </>
  )
}

type SheetView = 'main' | 'categories'

// Progressive disclosure: the sheet opens on Redemption mode, Kashrut and one Categories row that shows the picks; the row drills into the
// full list (a back header with Done, divided rows, a checkbox on each). Categories are multi-select: a tap toggles a row and stays in the
// list, "Show all" clears the picks, back or Done returns to the main view. The sheet keeps one height in both views (the header and the
// footer stay put, only the middle scrolls). Everything is a draft until Apply in the pinned footer; Reset clears the draft.
function SheetModal({ visible, values, onApply, categories, kashrutScopes, onClose }: { visible: boolean; values: RaayonitFilterValues; onApply: (next: RaayonitFilterValues) => void; categories: { id: RaayonitCategoryId; label: string }[]; kashrutScopes?: ReadonlySet<RaayonitCategoryId | 'all'>; onClose: () => void }) {
  const { t } = useLang()
  const [draft, setDraft] = useState<RaayonitFilterValues>(values)
  // Kashrut only where a drafted category has a kosher venue (food, not hotels or spas); while it is hidden, Apply sends "All".
  const kashrutShown = !kashrutScopes || kashrutOffered(kashrutScopes, kashrutSubjects(draft.categories))
  const [view, setView] = useState<SheetView>('main')
  const picked = draft.categories.map((id) => categories.find((c) => c.id === id)?.label).filter((l): l is string => !!l)
  const categoryLabel = picked.length === 0 ? t('raayonit_filter_all') : picked.length === 1 ? picked[0] : `${picked[0]} +${picked.length - 1}`
  return (
    <SwipeSheet visible={visible} onClose={onClose} scrimLabel={t('avatar_cancel')} style={styles.sheet}>
      <View style={styles.handle} />
      {view === 'main' ? (
        <SheetScrollView style={styles.body} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <AppText accessibilityRole="header" style={styles.sectionTitle}>{t('raayonit_redemption_mode')}</AppText>
          <View style={styles.segment} accessibilityRole="radiogroup">
            {REDEMPTION_MODE_FILTERS.map((m) => {
              const on = draft.mode === m
              return (
                <Pressable key={m} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} onPress={() => { tick(); setDraft((d) => ({ ...d, mode: m })) }} style={({ pressed }) => [styles.segmentItem, on && styles.segmentItemOn, pressed && styles.pressed]}>
                  <AppText numberOfLines={1} style={[styles.segmentText, on && styles.segmentTextOn]}>{t(REDEMPTION_MODE_LABEL_KEYS[m])}</AppText>
                </Pressable>
              )
            })}
          </View>
          {kashrutShown && <AppText accessibilityRole="header" style={styles.sectionTitle}>{t('filter_kashrut')}</AppText>}
          {kashrutShown && <View style={styles.segment} accessibilityRole="radiogroup">
            {KASHRUT_FILTERS.map((k) => {
              const on = draft.kashrut === k
              return (
                <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} accessibilityLabel={k === 'kosher' ? `${t('branch_kosher')}, ${t('filter_kashrut_kosher_hint')}` : t(KASHRUT_FILTER_LABEL_KEYS[k])} onPress={() => { tick(); setDraft((d) => ({ ...d, kashrut: k })) }} style={({ pressed }) => [styles.segmentItem, styles.kashrutItem, on && styles.segmentItemOn, pressed && styles.pressed]}>
                  <AppText numberOfLines={2} style={[styles.segmentText, styles.kashrutText, on && styles.segmentTextOn]}>{t(KASHRUT_FILTER_LABEL_KEYS[k])}</AppText>
                  {k === 'kosher' && <AppText numberOfLines={1} style={[styles.kashrutHint, on && styles.kashrutHintOn]}>{t('filter_kashrut_kosher_hint')}</AppText>}
                </Pressable>
              )
            })}
          </View>}
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('raayonit_categories')}: ${categoryLabel}`} onPress={() => { tick(); setView('categories') }} style={({ pressed }) => [styles.entry, pressed && styles.pressed]}>
            <LineIcon name="layoutGrid" size={18} color={colors.textMuted} strokeWidth={1.75} />
            <AppText numberOfLines={1} style={styles.entryLabel}>{t('raayonit_categories')}</AppText>
            <AppText autoDir numberOfLines={1} style={[styles.entryValue, picked.length > 0 && styles.entryValueOn]}>{categoryLabel}</AppText>
            <DirectionalIcon name="chevronEnd" size={18} color={colors.textMuted} strokeWidth={2} />
          </Pressable>
        </SheetScrollView>
      ) : (
        <>
          <View style={styles.listHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('raayonit_categories')} onPress={() => setView('main')} hitSlop={8} style={styles.back}>
              <DirectionalIcon name="chevronStart" size={20} color={colors.heading} strokeWidth={2} />
              <AppText accessibilityRole="header" style={styles.backTitle}>{t('raayonit_categories')}</AppText>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { tick(); setView('main') }} hitSlop={8} style={styles.done}>
              <AppText style={styles.doneText}>{t('raayonit_filter_done')}</AppText>
            </Pressable>
          </View>
          <SheetScrollView style={styles.body} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            {[{ id: 'all' as const, label: t('raayonit_filter_all') }, ...categories].map((c, i, all) => {
              const on = c.id === 'all' ? draft.categories.length === 0 : draft.categories.includes(c.id)
              const toggle = () => { tick(); setDraft((d) => ({ ...d, categories: c.id === 'all' ? [] : toggleRaayonitCategory(d.categories, c.id) })) }
              return (
                <Pressable key={c.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={c.label} onPress={toggle} style={({ pressed }) => [styles.row, i < all.length - 1 && styles.rowDivided, pressed && styles.rowPressed]}>
                  <AppText autoDir numberOfLines={2} style={[styles.rowLabel, on && styles.rowLabelOn]}>{c.label}</AppText>
                  <View style={[styles.box, on && styles.boxOn]}>{on && <LineIcon name="check" size={14} color={colors.white} strokeWidth={3} />}</View>
                </Pressable>
              )
            })}
          </SheetScrollView>
        </>
      )}
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={() => { tick(); setDraft(NO_RAAYONIT_FILTERS) }} style={({ pressed }) => [styles.reset, pressed && styles.pressed]}>
          <AppText style={styles.resetText}>{t('raayonit_filter_reset')}</AppText>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => { onApply(kashrutShown ? draft : { ...draft, kashrut: 'all' }); onClose() }} style={({ pressed }) => [styles.apply, pressed && styles.pressed]}>
          <AppText style={styles.applyText}>{t('raayonit_filter_apply')}</AppText>
        </Pressable>
      </View>
    </SwipeSheet>
  )
}

const styles = StyleSheet.create({
  trigger: { flexGrow: 1, flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.white, borderWidth: 1, borderColor: '#E2E8F0', ...webOnly({ cursor: 'pointer', userSelect: 'none' }) },
  triggerOn: { borderColor: colors.brand },
  triggerLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textStrong },
  triggerLabelOn: { color: colors.brand },
  badge: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: colors.white },
  pressed: { opacity: 0.75 },
  // One height for the main view and the category list, so drilling in never moves the header or the Apply footer.
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, height: '78%', maxHeight: 680, ...webOnly({ width: '100%', maxWidth: 560, alignSelf: 'center' }) },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginBottom: 8 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: colors.heading, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8 },
  segment: { flexDirection: 'row', gap: 4, marginHorizontal: 20, padding: 4, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, ...webOnly({ cursor: 'pointer' }) },
  segmentItemOn: { backgroundColor: colors.white, shadowColor: '#0B1B3D', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  segmentTextOn: { color: colors.brand, fontWeight: '700' },
  kashrutItem: { minHeight: 52, paddingVertical: 6 },
  kashrutText: { textAlign: 'center', lineHeight: 18 },
  kashrutHint: { fontSize: 11, lineHeight: 14, color: colors.textMuted, textAlign: 'center' },
  kashrutHintOn: { color: colors.brand },
  entry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginTop: 16, marginBottom: 12, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white, ...webOnly({ cursor: 'pointer' }) },
  entryLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.heading },
  entryValue: { flexShrink: 1, fontSize: 14, color: colors.textMuted },
  entryValueOn: { color: colors.brand, fontWeight: '700' },
  body: { flex: 1 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  back: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, ...webOnly({ cursor: 'pointer' }) },
  // Its own symmetric padding (not the header's paddingEnd, which RN-web does not flip in RTL) keeps Done off the sheet's edge.
  done: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, ...webOnly({ cursor: 'pointer' }) },
  doneText: { fontSize: 15, fontWeight: '700', color: colors.brand },
  backTitle: { fontSize: 17, fontWeight: '700', color: colors.heading },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14, ...webOnly({ cursor: 'pointer' }) },
  rowDivided: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  box: { width: 22, height: 22, borderRadius: 6, borderCurve: 'continuous', borderWidth: 1.5, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  boxOn: { borderColor: colors.brand, backgroundColor: colors.brand },
  rowPressed: { backgroundColor: 'rgba(0, 56, 184, 0.08)' },
  rowLabel: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.heading },
  rowLabelOn: { fontWeight: '700', color: colors.brand },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 },
  tile: { width: '48.5%', minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white, ...webOnly({ cursor: 'pointer' }) },
  tileOn: { borderColor: colors.brand, backgroundColor: colors.brandTint },
  tileText: { flex: 1, fontSize: 14, lineHeight: 18, fontWeight: '500', color: colors.textStrong },
  tileTextOn: { color: colors.brand, fontWeight: '700' },
  // Two balanced actions: the outlined Reset and the primary Apply; SwipeSheet adds the home-indicator inset under it.
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.white },
  reset: { flex: 1, minHeight: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white, ...webOnly({ cursor: 'pointer' }) },
  resetText: { fontSize: 15, fontWeight: '600', color: colors.heading },
  apply: { flex: 2, minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.heading, ...webOnly({ cursor: 'pointer' }) },
  applyText: { fontSize: 16, fontWeight: '700', color: colors.white },
})
