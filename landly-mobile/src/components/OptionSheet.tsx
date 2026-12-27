import { useState } from 'react'
import { Keyboard, Pressable, StyleSheet, View } from 'react-native'
import AppText from './AppText'
import LineIcon from './LineIcon'
import SelectRow from './SelectRow'
import SwipeSheet, { SheetScrollView } from './SwipeSheet'
import { useLang } from '../i18n/LangProvider'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

type Option = { value: string; label: string }

// A selector row that opens its options in a bottom sheet: a checkmark on the
// current one, and it closes on a choice, the Close button, the scrim, a swipe
// down or the system back gesture (web twin: components/ui/SelectField.tsx).
export default function OptionSelect({
  label,
  placeholder,
  options,
  value,
  onChange,
}: {
  label: string
  placeholder: string
  options: readonly Option[]
  value: string
  onChange: (value: string) => void
}) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const chosen = options.find((option) => option.value === value)
  const close = () => setOpen(false)
  return (
    <>
      <SelectRow
        label={label}
        value={chosen?.label ?? null}
        placeholder={placeholder}
        open={open}
        onPress={() => {
          Keyboard.dismiss()
          setOpen(true)
        }}
      />
      <SwipeSheet visible={open} onClose={close} scrimLabel={t('onb_close')} bottomPadding={12} style={styles.sheet}>
        <View style={styles.handle} />
        <View style={styles.titleRow}>
          <AppText accessibilityRole="header" style={styles.title}>{label}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={t('onb_close')} onPress={close} hitSlop={8} style={styles.close}>
            <LineIcon name="close" size={20} color={colors.heading} />
          </Pressable>
        </View>
        <SheetScrollView showsVerticalScrollIndicator={false} style={styles.list} accessibilityRole="radiogroup">
          {options.map((option) => {
            const selected = option.value === value
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  onChange(option.value)
                  close()
                }}
                style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
              >
                <AppText style={[styles.optionLabel, selected && styles.optionSelected]}>{option.label}</AppText>
                {selected && <LineIcon name="check" size={20} color={colors.brand} strokeWidth={2.25} />}
              </Pressable>
            )
          })}
        </SheetScrollView>
      </SwipeSheet>
    </>
  )
}

const styles = StyleSheet.create({
  sheet: {
    maxHeight: '85%',
    backgroundColor: colors.surfaceContainer,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 8,
    ...webOnly({ width: '100%', maxWidth: 560, alignSelf: 'center' }),
  },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginBottom: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20, paddingVertical: 6 },
  title: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.heading },
  close: { width: 44, height: 44, marginEnd: -10, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  list: { flexGrow: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 20, paddingVertical: 10, ...webOnly({ cursor: 'pointer' }) },
  optionPressed: { backgroundColor: colors.brandLight },
  optionLabel: { flex: 1, fontSize: 16, color: colors.heading },
  optionSelected: { fontWeight: '700', color: colors.brand },
})
