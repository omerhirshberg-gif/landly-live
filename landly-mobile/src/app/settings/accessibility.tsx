import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { SUPPORT_WHATSAPP_NUMBER } from '@shared/config'
import { ACCESSIBILITY_CONTACT, ACCESSIBILITY_SECTIONS, accessibilityWhatsAppLink } from '@shared/legal/accessibilityStatement'
import AppText from '../../components/AppText'
import ScreenHeader from '../../components/ScreenHeader'
import { useLang } from '../../i18n/LangProvider'
import { colors, radius } from '../../theme'

// The Accessibility Statement (web: /accessibility), in the settings stack: the same sections as the website
// (lib/legal/accessibilityStatement.ts), with the team's details as tappable rows.

// The accessibility line is WhatsApp only, never a voice call. The app's own link first; where the system
// won't say it can open it (no scheme declared in this binary, or WhatsApp not installed), wa.me does.
async function openWhatsApp(message: string) {
  const web = accessibilityWhatsAppLink(message)
  if (Platform.OS !== 'web') {
    const app = `whatsapp://send?phone=${SUPPORT_WHATSAPP_NUMBER}&text=${encodeURIComponent(message)}`
    try {
      if (await Linking.canOpenURL(app)) {
        await Linking.openURL(app)
        return
      }
    } catch {
      // Falls through to wa.me.
    }
  }
  await Linking.openURL(web).catch(() => {})
}

export default function AccessibilityScreen() {
  const { t } = useLang()

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={t('nav_accessibility')} />
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.card}>
          <AppText accessibilityRole="header" style={styles.title}>{t('a11y_title')}</AppText>
          <AppText style={styles.updated}>{t('a11y_updated_label')} {t('a11y_updated_date')}</AppText>
          <AppText style={[styles.paragraph, styles.intro]}>{t('a11y_intro')}</AppText>

          {ACCESSIBILITY_SECTIONS.map((section) => (
            <View key={section.id} style={styles.section}>
              <AppText accessibilityRole="header" style={styles.heading}>{t(section.heading)}</AppText>
              {section.paragraphs?.map((key) => <AppText key={key} style={styles.paragraph}>{t(key)}</AppText>)}
              {section.items?.map((key) => (
                <View key={key} style={styles.item}>
                  <AppText style={styles.marker} accessibilityElementsHidden importantForAccessibility="no">•</AppText>
                  <AppText style={[styles.paragraph, styles.itemText]}>{t(key)}</AppText>
                </View>
              ))}
            </View>
          ))}

          <View style={styles.contacts}>
            {ACCESSIBILITY_CONTACT.map((row) => {
              const value = row.valueKey ? t(row.valueKey) : row.value!
              const whatsapp = row.kind === 'whatsapp'
              const link = whatsapp || row.kind === 'email'
              const open = () => void (whatsapp ? openWhatsApp(t('a11y_whatsapp_message')) : Linking.openURL(`mailto:${value}`).catch(() => {}))
              return (
                <Pressable
                  key={row.kind}
                  accessible
                  accessibilityRole={link ? 'link' : 'text'}
                  accessibilityLabel={`${t(row.label)}: ${value}`}
                  accessibilityHint={whatsapp ? t('a11y_whatsapp_hint') : undefined}
                  disabled={!link}
                  onPress={link ? open : undefined}
                  style={styles.contact}
                >
                  <AppText style={styles.contactLabel}>{t(row.label)}</AppText>
                  <AppText ltr={link} style={[styles.contactValue, link && styles.contactLink]}>{value}</AppText>
                </Pressable>
              )
            })}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
  card: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 20 },
  title: { fontSize: 22, lineHeight: 30, fontWeight: '800', color: colors.heading },
  updated: { marginTop: 4, fontSize: 13, color: colors.textMuted },
  intro: { marginTop: 16 },
  section: { marginTop: 24 },
  heading: { fontSize: 17, lineHeight: 24, fontWeight: '700', color: colors.heading, marginBottom: 6 },
  paragraph: { fontSize: 15, lineHeight: 24, color: colors.body, marginTop: 4 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  marker: { marginTop: 4, fontSize: 15, lineHeight: 24, color: colors.textMuted },
  itemText: { flex: 1 },
  contacts: { marginTop: 12, borderTopWidth: 1, borderTopColor: colors.borderLight },
  contact: { minHeight: 48, justifyContent: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  contactLabel: { fontSize: 13, color: colors.textMuted },
  contactValue: { fontSize: 16, fontWeight: '600', color: colors.heading },
  contactLink: { color: colors.brand },
})
