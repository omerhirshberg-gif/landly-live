import { useEffect, useRef } from 'react'
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from 'react-native'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// The business search on the Raayonit hub and in its "Show all" sheet (web: components/raayonit/RaayonitSearchField.tsx): filters as you type,
// the keyboard's Search key only closes the keyboard, and an X at the reading-direction end clears the text (iOS's own clear button has no Android
// counterpart). Its parent scroll views use keyboardShouldPersistTaps="handled", so the X works on the first tap and leaves the keyboard as it was.
export default function RaayonitSearchField({ value, onChangeText, onFocus, onBlur, style }: { value: string; onChangeText: (next: string) => void; onFocus?: () => void; onBlur?: () => void; style?: StyleProp<ViewStyle> }) {
  const { t, isRtl } = useLang()
  const input = useRef<TextInput>(null)
  // Android's Back button hides the keyboard but leaves the field focused, so the next tap on it would not count as a focus: blur it too.
  const watch = useRef<{ remove: () => void } | null>(null)
  const unwatch = () => { watch.current?.remove(); watch.current = null }
  useEffect(() => () => watch.current?.remove(), [])
  return (
    <View style={[styles.search, style]}>
      <LineIcon name="search" size={16} color={colors.textFaint} strokeWidth={2} />
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => {
          unwatch()
          if (Platform.OS === 'android') watch.current = Keyboard.addListener('keyboardDidHide', () => input.current?.blur())
          onFocus?.()
        }}
        onBlur={() => { unwatch(); onBlur?.() }}
        placeholder={t('raayonit_search_business')}
        placeholderTextColor={colors.textFaint}
        accessibilityLabel={t('raayonit_search_business')}
        returnKeyType="search"
        onSubmitEditing={() => Keyboard.dismiss()}
        autoCorrect={false}
        style={[styles.input, { textAlign: isRtl ? 'right' : 'left' }]}
      />
      {value !== '' && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('raayonit_clear_search')} onPress={() => onChangeText('')} style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
          <LineIcon name="close" size={16} color={colors.textMuted} strokeWidth={2} />
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  search: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: '#F1F5F9' },
  input: { flex: 1, minWidth: 0, height: '100%', fontSize: 15, color: colors.textStrong, paddingVertical: 0, ...webOnly({ outlineStyle: 'none' }) },
  // A 44pt target that takes up the field's end padding.
  clear: { width: 44, height: 44, marginStart: -8, marginEnd: -14, alignItems: 'center', justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  pressed: { opacity: 0.6 },
})
