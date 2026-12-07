import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import AppText from './AppText'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'
import { tick } from '../lib/haptics'
import { webOnly } from '../lib/webStyles'

export interface FilterChip { key: string; label: string; onRemove: () => void }

// The active filters under the Raayonit hub's toolbar (web: components/raayonit/FilterChips.tsx): a low-profile wrapping strip of 28pt
// pills, one per filter, each in full and removable with its ×, side by side (never one truncated line, never a tall stack), then an
// inline "Clear all".
export default function FilterChips({ chips, onClearAll, style }: { chips: FilterChip[]; onClearAll: () => void; style?: StyleProp<ViewStyle> }) {
  const { t } = useLang()
  return (
    <View style={[styles.strip, style]}>
      {chips.map((chip) => (
        <Pressable
          key={chip.key}
          accessibilityRole="button"
          accessibilityLabel={t('raayonit_filter_remove').replace('{label}', chip.label)}
          onPress={() => { tick(); chip.onRemove() }}
          hitSlop={{ top: 8, bottom: 8 }}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
        >
          <AppText autoDir style={styles.label}>{chip.label}</AppText>
          <LineIcon name="close" size={12} color="#64748B" strokeWidth={2.25} />
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" onPress={() => { tick(); onClearAll() }} hitSlop={8} style={styles.clear}>
        <AppText style={styles.clearText}>{t('raayonit_filter_clear_all')}</AppText>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 28, maxWidth: '100%', paddingStart: 10, paddingEnd: 8, paddingVertical: 4, borderRadius: 6, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: 'rgba(248, 250, 252, 0.9)', ...webOnly({ cursor: 'pointer' }) },
  label: { flexShrink: 1, fontSize: 12, lineHeight: 16, fontWeight: '500', color: '#334155' },
  pressed: { opacity: 0.7 },
  clear: { minHeight: 28, justifyContent: 'center', paddingHorizontal: 6, ...webOnly({ cursor: 'pointer' }) },
  clearText: { fontSize: 12, fontWeight: '600', color: '#2563EB' },
})
