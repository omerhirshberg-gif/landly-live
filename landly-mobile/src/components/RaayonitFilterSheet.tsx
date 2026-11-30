import { useState } from 'react'
import {Pressable, StyleSheet, View } from 'react-native'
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
  category: RaayonitCategoryId | 'all'
  /** Redemption mode: everything, redeemed in the branches, or online. */
  mode: RedemptionModeFilter
}
export const NO_RAAYONIT_FILTERS: RaayonitFilterValues = { category: 'all', mode: 'all' }
export const raayonitFilterCount = (v: RaayonitFilterValues): number => Number(v.category !== 'all') + Number(v.mode !== 'all')
/** Which group a button holds: the Filter button has the categories, the Location button the regions. */
export type RaayonitFilterMode = 'category' | 'region'

// The Raayonit hub's "Filter" button (web: the same control in components/raayonit/RaayonitFilterMenu.tsx): a rounded button with a sliders
// glyph and a count badge, beside the search field. It opens one bottom sheet with two groups, Category (Raayonit's categories) and
// Region, as selectable tiles. The picks are a draft until "Apply"; "Reset" clears the draft.
export default function RaayonitFilterSheet({
  values,
  onApply,
  categories,
  mode = 'category',
  location = null,
  onLocationApply,
}: {
  values: RaayonitFilterValues
  onApply: (next: RaayonitFilterValues) => void
  categories: { id: RaayonitCategoryId; label: string }[]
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
  const count = mode === 'region' ? Number(!!location) : Number(values.category !== 'all') + Number(values.mode !== 'all')
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}${count > 0 ? ` (${count})` : ''}`}
        accessibilityState={{ expanded: open }}
        onPress={() => { setSession((n) => n + 1); setOpen(true) }}
        style={({ pressed }) => [styles.trigger, count > 0 && styles.triggerOn, pressed && styles.pressed]}
      >
        <LineIcon name={mode === 'region' ? 'pin' : 'sliders'} size={16} color={count > 0 ? colors.brand : colors.textStrong} strokeWidth={1.75} />
        <AppText style={[styles.triggerLabel, count > 0 && styles.triggerLabelOn]}>{label}</AppText>
        {count > 0 && <View style={styles.badge}><AppText ltr style={styles.badgeText}>{String(count)}</AppText></View>}
      </Pressable>
      {mode === 'region'
        ? <LocationSheet key={session} visible={open} filter={location} onApply={(next) => onLocationApply?.(next)} onClose={() => setOpen(false)} />
        : <SheetModal key={session} visible={open} values={values} onApply={onApply} categories={categories} onClose={() => setOpen(false)} />}
    </>
  )
}

type SheetView = 'main' | 'categories'

// Progressive disclosure: the sheet opens on two things only, Redemption mode (All / In-store / Online) and one Categories row that shows the
// pick; tapping the row drills into the full list (a back header, single-column rows, a check on the active one) and choosing returns to the
// main view. Everything is a draft until Apply in the pinned footer; Reset clears the draft.
function SheetModal({ visible, values, onApply, categories, onClose }: { visible: boolean; values: RaayonitFilterValues; onApply: (next: RaayonitFilterValues) => void; categories: { id: RaayonitCategoryId; label: string }[]; onClose: () => void }) {
  const { t } = useLang()
  const [draft, setDraft] = useState<RaayonitFilterValues>(values)
  const [view, setView] = useState<SheetView>('main')
  const categoryLabel = draft.category === 'all' ? t('raayonit_filter_all') : categories.find((c) => c.id === draft.category)?.label ?? t('raayonit_filter_all')
  return (
    <SwipeSheet visible={visible} onClose={onClose} scrimLabel={t('avatar_cancel')} style={styles.sheet}>
      <View style={styles.handle} />
      {view === 'main' ? (
        <SheetScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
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
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('raayonit_categories')}: ${categoryLabel}`} onPress={() => { tick(); setView('categories') }} style={({ pressed }) => [styles.entry, pressed && styles.pressed]}>
            <LineIcon name="layoutGrid" size={18} color={colors.textMuted} strokeWidth={1.75} />
            <AppText numberOfLines={1} style={styles.entryLabel}>{t('raayonit_categories')}</AppText>
            <AppText autoDir numberOfLines={1} style={[styles.entryValue, draft.category !== 'all' && styles.entryValueOn]}>{categoryLabel}</AppText>
            <DirectionalIcon name="chevronEnd" size={18} color={colors.textMuted} strokeWidth={2} />
          </Pressable>
        </SheetScrollView>
      ) : (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel={t('raayonit_categories')} onPress={() => setView('main')} hitSlop={8} style={styles.back}>
            <DirectionalIcon name="chevronStart" size={20} color={colors.heading} strokeWidth={2} />
            <AppText accessibilityRole="header" style={styles.backTitle}>{t('raayonit_categories')}</AppText>
          </Pressable>
          <SheetScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
            {[{ id: 'all' as const, label: t('raayonit_filter_all') }, ...categories].map((c) => {
              const on = draft.category === c.id
              return (
                <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} onPress={() => { tick(); setDraft((d) => ({ ...d, category: c.id })); setView('main') }} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                  <AppText autoDir numberOfLines={2} style={[styles.rowLabel, on && styles.rowLabelOn]}>{c.label}</AppText>
                  {on && <LineIcon name="check" size={20} color={colors.brand} strokeWidth={2.4} />}
                </Pressable>
              )
            })}
          </SheetScrollView>
        </>
      )}
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={() => setDraft((d) => ({ ...d, category: 'all', mode: 'all' }))} hitSlop={8} style={styles.reset}>
          <AppText style={styles.resetText}>{t('raayonit_filter_reset')}</AppText>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => { onApply(draft); onClose() }} style={({ pressed }) => [styles.apply, pressed && styles.pressed]}>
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
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, maxHeight: '86%', ...webOnly({ width: '100%', maxWidth: 560, alignSelf: 'center' }) },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginBottom: 8 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: colors.heading, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 8 },
  segment: { flexDirection: 'row', gap: 4, marginHorizontal: 20, padding: 4, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, ...webOnly({ cursor: 'pointer' }) },
  segmentItemOn: { backgroundColor: colors.white, shadowColor: '#0B1B3D', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  segmentTextOn: { color: colors.brand, fontWeight: '700' },
  entry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginTop: 16, marginBottom: 12, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white, ...webOnly({ cursor: 'pointer' }) },
  entryLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.heading },
  entryValue: { flexShrink: 1, fontSize: 14, color: colors.textMuted },
  entryValueOn: { color: colors.brand, fontWeight: '700' },
  back: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, ...webOnly({ cursor: 'pointer' }) },
  backTitle: { fontSize: 17, fontWeight: '700', color: colors.heading },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, ...webOnly({ cursor: 'pointer' }) },
  rowPressed: { backgroundColor: 'rgba(0, 56, 184, 0.08)' },
  rowLabel: { flex: 1, fontSize: 16, fontWeight: '500', color: colors.heading },
  rowLabelOn: { fontWeight: '700', color: colors.brand },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 },
  tile: { width: '48.5%', minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white, ...webOnly({ cursor: 'pointer' }) },
  tileOn: { borderColor: colors.brand, backgroundColor: colors.brandTint },
  tileText: { flex: 1, fontSize: 14, lineHeight: 18, fontWeight: '500', color: colors.textStrong },
  tileTextOn: { color: colors.brand, fontWeight: '700' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4, marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.white },
  reset: { minHeight: 48, justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  resetText: { fontSize: 15, fontWeight: '600', color: colors.body, textDecorationLine: 'underline' },
  apply: { flex: 1, minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.heading, ...webOnly({ cursor: 'pointer' }) },
  applyText: { fontSize: 16, fontWeight: '700', color: colors.white },
})
