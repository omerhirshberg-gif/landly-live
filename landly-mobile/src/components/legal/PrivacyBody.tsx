import { useMemo, useRef } from 'react'
import { Linking, Platform, StyleSheet, Text, View, type TextStyle } from 'react-native'
import { SUPPORT_EMAIL } from '@shared/config'
import { isolate } from '@shared/legal/bidi'
import { isLtrToken, privacyPolicy, type PolicyBlock, type PolicyInline } from '@shared/legal/privacyPolicyContent'
import { useLang } from '../../i18n/LangProvider'
import { colors, radius } from '../../theme'

// The Privacy Policy text, shared by the settings screen (app/settings/privacy.tsx) and the sign-up reader
// (LegalReaderSheet), from lib/legal/privacyPolicyContent.ts (checked word for word against the website's). In
// Hebrew, addresses, numbers, URLs and code are wrapped in Unicode isolates so they keep their left-to-right order.
// `onJump` gets a section's offset inside this block, for the contents list and in-text section links.
export default function PrivacyBody({ onJump }: { onJump: (y: number) => void }) {
  const { lang, isRtl } = useLang()
  const policy = useMemo(() => privacyPolicy(lang), [lang])
  const dir: TextStyle = { textAlign: isRtl ? 'auto' : 'left', writingDirection: isRtl ? 'rtl' : 'ltr' }
  const ltr = (token: string) => (isRtl ? isolate(token) : token)
  const offsets = useRef<Record<string, number>>({})

  const open = (href: string) => {
    if (href.startsWith('#')) {
      const y = offsets.current[href.slice(1)]
      if (y !== undefined) onJump(y)
    } else Linking.openURL(href).catch(() => {})
  }

  const runs = (parts: PolicyInline[]) =>
    parts.map((part, i) => {
      if (typeof part === 'string') return part
      if ('bold' in part) return <Text key={i} style={styles.bold}>{part.bold}</Text>
      if ('code' in part) return <Text key={i} style={styles.code}>{ltr(part.code)}</Text>
      const href = 'link' in part ? part.href : `mailto:${SUPPORT_EMAIL}`
      const label = 'link' in part ? part.link : SUPPORT_EMAIL
      return (
        <Text key={i} accessibilityRole="link" onPress={() => open(href)} style={styles.link}>
          {isLtrToken(part) ? ltr(label) : label}
        </Text>
      )
    })

  const block = (b: PolicyBlock, key: number) => {
    switch (b.kind) {
      case 'h3':
        return <Text key={key} accessibilityRole="header" style={[styles.text, dir, styles.h3]}>{b.text}</Text>
      case 'p':
        return <Text key={key} style={[styles.text, dir, styles.p]}>{runs(b.text)}</Text>
      case 'callout':
        return (
          <View key={key} style={styles.callout}>
            <Text style={[styles.text, dir, styles.calloutText]}>{runs(b.text)}</Text>
          </View>
        )
      case 'ul':
      case 'ol':
        return (
          <View key={key} style={styles.list}>
            {b.items.map((item, i) => (
              <View key={i} style={styles.item}>
                <Text style={[styles.text, dir, styles.marker]}>{b.kind === 'ol' ? `${i + 1}.` : '•'}</Text>
                <Text style={[styles.text, dir, styles.itemText]}>{runs(item)}</Text>
              </View>
            ))}
          </View>
        )
      case 'address':
        return (
          <View key={key} style={styles.address}>
            {b.lines.map((line, i) => (
              <Text key={i} style={[styles.text, dir]}>{runs(line)}</Text>
            ))}
          </View>
        )
    }
  }

  return (
    <View>
      <Text accessibilityRole="header" style={[styles.text, dir, styles.title]}>{policy.title}</Text>
      <Text style={[styles.text, dir, styles.updated]}>{policy.updatedLabel} {policy.updatedDate}</Text>
      <Text style={[styles.text, dir, styles.p]}>{runs(policy.intro)}</Text>

      <View style={styles.contents}>
        <Text accessibilityRole="header" style={[styles.text, dir, styles.contentsTitle]}>{policy.contents}</Text>
        {policy.sections.map((s, i) => (
          <Text key={s.id} accessibilityRole="link" onPress={() => open(`#${s.id}`)} style={[styles.text, dir, styles.contentsLink]}>
            {i + 1}. {s.title}
          </Text>
        ))}
      </View>

      {policy.sections.map((section, i) => (
        <View
          key={section.id}
          style={[styles.section, i > 0 && styles.sectionDivider]}
          // The section's position inside the card, for the jump links.
          onLayout={(e) => {
            offsets.current[section.id] = e.nativeEvent.layout.y
          }}
        >
          <Text accessibilityRole="header" style={[styles.text, dir, styles.h2]}>
            {i + 1}. {section.title}
          </Text>
          {section.blocks.map(block)}
        </View>
      ))}
    </View>
  )
}

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' })

const styles = StyleSheet.create({
  text: { color: colors.text, fontSize: 15, lineHeight: 24 },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '800', color: colors.textStrong },
  updated: { marginTop: 2, fontSize: 13, color: colors.textMuted },
  p: { marginTop: 12 },
  contents: { marginTop: 20, padding: 16, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  contentsTitle: { fontSize: 13, fontWeight: '700', color: colors.textStrong, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 },
  contentsLink: { paddingVertical: 4, color: colors.brand },
  section: { paddingTop: 24 },
  sectionDivider: { marginTop: 24, borderTopWidth: 1, borderTopColor: colors.border },
  h2: { fontSize: 19, lineHeight: 26, fontWeight: '800', color: colors.textStrong },
  h3: { marginTop: 16, fontSize: 16, fontWeight: '700', color: colors.textStrong },
  list: { marginTop: 10, gap: 8 },
  item: { flexDirection: 'row', gap: 8 },
  marker: { width: 18, color: colors.textFaint },
  itemText: { flex: 1 },
  bold: { fontWeight: '700', color: colors.textStrong },
  code: { fontFamily: mono, fontSize: 14, backgroundColor: colors.borderLight },
  link: { color: colors.brand, fontWeight: '600', textDecorationLine: 'underline' },
  callout: { marginTop: 12, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brandLight, backgroundColor: colors.brandTint },
  calloutText: { color: colors.textStrong },
  address: { marginTop: 12, padding: 16, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, gap: 2 },
})
