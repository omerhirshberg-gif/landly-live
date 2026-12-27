import type { ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors } from '../theme'

// A tab screen's action bar, pinned under its scroll (Edit profile's Cancel /
// Save): a hairline above, the actions equal width. It sits outside the
// ScrollView, so iOS gives it no automatic inset: the native safe area lifts it
// above the floating tab bar. Android's and web's tab bar takes its own space
// in the layout.
export default function PinnedFooter({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={Platform.OS === 'ios' ? ['bottom'] : []}>
      <View style={styles.footer}>{children}</View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { backgroundColor: colors.white },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white },
})
