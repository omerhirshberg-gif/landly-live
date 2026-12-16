import { BlurView } from 'expo-blur'
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native'
import { GlassFallback } from './GlassBackButton'
import LineIcon from './LineIcon'
import { useLang } from '../i18n/LangProvider'
import { API_BASE_URL } from '../lib/env'
import { webOnly } from '../lib/webStyles'
import { colors, hairline } from '../theme'

const isIos = Platform.OS === 'ios'

// The offer screen's share button, floating over the picture beside the heart (web: components/offers/OfferHeroControls.tsx).
// The offer's page on the website, through the system share sheet: React Native's own Share, so no native module is added.
export default function GlassShareButton({ offerId, size = 42 }: { offerId: string; size?: number }) {
  const { t } = useLang()
  const share = () => {
    const url = `${API_BASE_URL}/offers/${encodeURIComponent(offerId)}`
    Share.share(Platform.OS === 'ios' ? { url } : { message: url }).catch(() => {})
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('offer_share')} onPress={share} style={styles.target}>
      {({ pressed }) => (
        <View style={[styles.shadow, { width: size, height: size, borderRadius: size / 2 }, pressed && styles.pressed]}>
          <View style={[styles.surface, { borderRadius: size / 2 }]}>
            {isIos && (
              <GlassFallback>
                <BlurView tint="systemChromeMaterial" intensity={80} style={StyleSheet.absoluteFill} />
              </GlassFallback>
            )}
            <LineIcon name="share" size={20} color={colors.heading} strokeWidth={2} />
          </View>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  target: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', ...webOnly({ cursor: 'pointer' }) },
  // Casts the shadow; the surface inside clips the blur to the circle.
  shadow: {
    backgroundColor: isIos ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.94)',
    shadowColor: colors.textStrong,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 3,
  },
  surface: {
    flex: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: hairline,
    borderColor: 'rgba(255, 255, 255, 0.6)',
  },
  pressed: { opacity: 0.6 },
})
