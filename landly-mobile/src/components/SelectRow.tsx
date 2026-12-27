import type { ReactNode } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import AppText from './AppText'
import DirectionalIcon from './DirectionalIcon'
import { webOnly } from '../lib/webStyles'
import { colors, radius } from '../theme'

// Edit profile's one-line selector field (customer type, country of origin,
// region in Israel): an optional leading mark, the value or its placeholder,
// and a chevron at the trailing edge. Tapping it opens a bottom sheet.
export default function SelectRow({
  label,
  value,
  placeholder,
  leading,
  open,
  onPress,
}: {
  /** The field's name, read with the value by screen readers. */
  label: string
  value: string | null
  placeholder: string
  leading?: ReactNode
  open: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? placeholder}`}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {leading}
      <AppText numberOfLines={1} style={[styles.value, !value && styles.placeholder]}>
        {value ?? placeholder}
      </AppText>
      <DirectionalIcon name="chevronEnd" size={18} color={colors.textFaint} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
    ...webOnly({ cursor: 'pointer' }),
  },
  pressed: { backgroundColor: colors.brandLight },
  value: { flex: 1, fontSize: 16, color: colors.heading },
  placeholder: { color: colors.textFaint },
})
