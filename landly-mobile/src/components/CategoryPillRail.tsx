import { memo } from 'react'
import { Pressable, ScrollView, StyleSheet } from 'react-native'
import AppText from './AppText'
import useCenterPill from '../lib/useCenterPill'
import useRailStart from '../lib/useRailStart'
import { colors } from '../theme'

// The category pills of a list sheet: one horizontal row that keeps its own 44pt (a ScrollView otherwise shrinks inside the sheet's fixed
// height and squeezes the pills into the list), opens at the reading-direction start and scrolls a remembered pill into view once.
// `ids` already includes 'all'. Web: the pills of components/member/FindBusinessDialog.tsx.
function CategoryPillRail({ ids, active, onSelect, labelOf }: { ids: readonly string[]; active: string; onSelect: (id: string) => void; labelOf: (id: string) => string }) {
  const [ref, onSize] = useRailStart<ScrollView>()
  const centerPill = useCenterPill(active, ref)
  return (
    <ScrollView ref={ref} onContentSizeChange={onSize} horizontal showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} overScrollMode="never" keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.pills}>
      {ids.map((id) => (
        <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: active === id, checked: active === id }} onLayout={centerPill(id)} onPress={() => onSelect(id)} style={[styles.pill, active === id && styles.pillOn]}>
          <AppText numberOfLines={1} style={[styles.text, active === id && styles.textOn]}>{labelOf(id)}</AppText>
        </Pressable>
      ))}
    </ScrollView>
  )
}

export default memo(CategoryPillRail)

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 0, height: 44, marginBottom: 10 },
  pills: { alignItems: 'center', gap: 8, paddingStart: 16, paddingEnd: 24 },
  pill: { flexShrink: 0, minHeight: 44, maxWidth: 260, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: colors.white },
  pillOn: { borderColor: colors.brand, backgroundColor: colors.brand },
  text: { fontSize: 13, fontWeight: '600', color: '#334155' },
  textOn: { color: '#FFFFFF' },
})
