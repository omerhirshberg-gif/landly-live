import { Linking, Pressable, StyleSheet, View } from 'react-native'
import { isolateLtr } from '@shared/home/superShowcase'
import { firstPhone, normalizeWebsiteUrl, RAAYONIT_BOOKING_LINE } from '@shared/offers/contact'
import AppText from './AppText'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// The business's own website and, for a single-location business, its phone: two quiet buttons under the offer's (or voucher's) header.
// Each shows only when the card has the field. The number is isolated left-to-right inside a right-to-left screen.
// `raayonitBooking`: a hotel booked only through Raayonit. Its own number would send the guest the wrong way, so it gives way to one full-width
// button under the website: "Call Raayonit to book" over the reservations line and its extension (03-9223392 · ext. 4), dialled with the extension.
// Web: components/offers/ContactActions.tsx.
export default function ContactActions({ websiteUrl, phone, stack = false, equal = false, raayonitBooking = false }: { websiteUrl?: string; phone?: string; stack?: boolean; equal?: boolean; raayonitBooking?: boolean }) {
  const { t } = useLang()
  const site = normalizeWebsiteUrl(websiteUrl)
  const call = raayonitBooking ? null : firstPhone(phone)
  if (!site && !call && !raayonitBooking) return null
  const row = (site || call) ? (
    <View style={equal ? styles.equalRow : stack ? styles.column : styles.row}>
      {site ? (
        <Pressable accessibilityRole="link" accessibilityLabel={t('offer_visit_website')} onPress={() => Linking.openURL(site).catch(() => {})} style={({ pressed }) => [styles.button, stack && styles.buttonStack, equal && styles.buttonEqual, pressed && styles.pressed]}>
          <LineIcon name="globe" size={16} color={colors.brand} strokeWidth={1.75} />
          <AppText style={styles.label}>{t('offer_visit_website')}</AppText>
        </Pressable>
      ) : null}
      {call ? (
        <Pressable accessibilityRole="link" accessibilityLabel={`${t('offer_call')} ${call.display}`} onPress={() => Linking.openURL(call.href).catch(() => {})} style={({ pressed }) => [styles.button, stack && styles.buttonStack, equal && styles.buttonEqual, pressed && styles.pressed]}>
          <LineIcon name="call" size={16} color={colors.brand} strokeWidth={1.75} />
          <AppText ltr numberOfLines={1} style={styles.label}>{call.display}</AppText>
        </Pressable>
      ) : null}
    </View>
  ) : null
  if (!raayonitBooking) return row
  const line = `${isolateLtr(RAAYONIT_BOOKING_LINE.display)} · ${t('phone_ext').replace('{ext}', RAAYONIT_BOOKING_LINE.ext)}`
  return (
    <View style={styles.column}>
      {row}
      <Pressable accessibilityRole="link" accessibilityLabel={`${t('hotel_call_raayonit')}, ${line}`} onPress={() => Linking.openURL(RAAYONIT_BOOKING_LINE.href).catch(() => {})} style={({ pressed }) => [styles.booking, pressed && styles.bookingPressed]}>
        <View style={styles.bookingIcon}><LineIcon name="phoneCall" size={18} color={colors.brand} strokeWidth={1.75} /></View>
        <View style={styles.bookingText}>
          <AppText numberOfLines={2} style={styles.bookingLabel}>{t('hotel_call_raayonit')}</AppText>
          <AppText numberOfLines={1} style={styles.bookingLine}>{line}</AppText>
        </View>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  // A full-width, 52pt row in a column (the offer page's action stack), the label centred.
  column: { alignSelf: 'stretch', gap: 12 },
  buttonStack: { alignSelf: 'stretch', minHeight: 52, justifyContent: 'center', borderRadius: 16 },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', ...webOnly({ cursor: 'pointer' }) },
  // The business card's pair: equal 44pt buttons side by side (one alone takes the full width).
  equalRow: { alignSelf: 'stretch', flexDirection: 'row', gap: 10 },
  // Tighter sides (10pt) and icon gap (6pt) than a free-width button, so a full number such as 1-599-599-779 fits half a phone's width.
  buttonEqual: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 12, borderColor: '#CBD5E1' },
  pressed: { opacity: 0.6 },
  // The Raayonit reservations line: a tinted full-width button, a 40pt icon badge, the action over the number and its extension.
  booking: { alignSelf: 'stretch', minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, borderColor: '#BFD3F5', backgroundColor: colors.brandTint, ...webOnly({ cursor: 'pointer' }) },
  bookingPressed: { backgroundColor: colors.brandLight },
  bookingIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  bookingText: { flex: 1, minWidth: 0, gap: 2 },
  bookingLabel: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.brand },
  bookingLine: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
  label: { fontSize: 14, fontWeight: '700', color: colors.brand },
})
