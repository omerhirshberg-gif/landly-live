import { StyleSheet, View } from 'react-native'
import { isolateEmails } from '@shared/legal/bidi'
import { termsSections } from '@shared/legal/termsSections'
import { useRaayonitConfirmed } from '@shared/flags/raayonitDisplayStore'
import AppText from '../AppText'
import { useLang } from '../../i18n/LangProvider'
import { colors } from '../../theme'

// The Terms of Service text, shared by the settings screen (app/settings/terms.tsx) and the sign-up reader
// (LegalReaderSheet): the same sections as the website (lib/legal/termsSections.ts).
// `onSectionLayout` reports where each section starts, for a screen that opens at one of them.
export default function TermsBody({ onSectionLayout }: { onSectionLayout?: (heading: string, y: number) => void }) {
  const { t, isRtl } = useLang()
  const sections = termsSections(useRaayonitConfirmed())
  const text = (key: Parameters<typeof t>[0]) => (isRtl ? isolateEmails(t(key)) : t(key))

  return (
    <View>
      <AppText accessibilityRole="header" style={styles.title}>{t('terms_title')}</AppText>
      <AppText style={styles.updated}>
        {t('terms_updated_label')} {t('terms_updated_date')}
      </AppText>

      {sections.map((section) => (
        <View key={section.heading} style={styles.section} onLayout={onSectionLayout && ((e) => onSectionLayout(section.heading, e.nativeEvent.layout.y))}>
          <AppText accessibilityRole="header" style={styles.heading}>{t(section.heading)}</AppText>
          {section.body.map((part) =>
            Array.isArray(part) ? (
              <AppText key={part[1]} style={styles.paragraph}>
                <AppText style={styles.label}>{t(part[0])}</AppText> {text(part[1])}
              </AppText>
            ) : (
              <AppText key={part} style={styles.paragraph}>{text(part)}</AppText>
            )
          )}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  title: { fontSize: 22, lineHeight: 30, fontWeight: '800', color: colors.heading },
  updated: { marginTop: 4, fontSize: 13, color: colors.textMuted },
  section: { marginTop: 24 },
  heading: { fontSize: 17, lineHeight: 24, fontWeight: '700', color: colors.heading, marginBottom: 6 },
  paragraph: { fontSize: 15, lineHeight: 24, color: colors.body, marginTop: 4 },
  label: { fontWeight: '700', color: colors.heading },
})
