import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import type { OfferDocument } from '@shared/firebase/offers'
import { perkBrand } from '@shared/perks/perksFilter'
import { localizedBusinessName } from '@shared/business/businessText'
import AppText from './AppText'
import { HeroMediaView, useHeroMedia } from './OfferHero'
import ContactActions from './ContactActions'
import DirectionalIcon from './DirectionalIcon'
import MerchantBadge from './MerchantBadge'
import { useLang } from '../i18n/LangProvider'
import { secureImageUrl } from '../lib/imageSource'
import { useLayout } from '../lib/useLayout'
import { webOnly } from '../lib/webStyles'
import { colors } from '../theme'

// The brand's card at the foot of the offer page: the business's own picture as the banner (none when it has no picture; never a
// category panel), its logo centred across the banner's lower edge when that is a second picture, then its website (only when Raayonit or GoLandly hold one) and "To brand page", which opens the
// Perks catalogue filtered to that brand. No description: only what the data holds. Web: components/offers/BrandSpotlight.tsx.
export default function BrandSpotlight({ offer }: { offer: OfferDocument }) {
  const { t, lang } = useLang()
  const { width } = useLayout()
  const hero = useHeroMedia(offer)
  const name = perkBrand(offer)
  const shown = localizedBusinessName(offer, lang).text || name
  if (!name || offer.perkScope === 'multi_chain') return null
  const logoUri = hero.badgeLogo ? secureImageUrl(hero.badgeLogo) || hero.badgeLogo : null
  const banner = hero.media.kind !== 'name'
  return (
    <View style={styles.card}>
      {banner && (
        <View style={styles.banner}>
          <HeroMediaView state={hero} name={shown} width={width} side={96} />
        </View>
      )}
      {logoUri && (
        <View style={styles.logoSeam}>
          <MerchantBadge logoUri={logoUri} height={56} large />
        </View>
      )}
      <View style={[styles.body, !logoUri && styles.bodyPlain]}>
        <AppText accessibilityRole="header" style={styles.name}>{shown}</AppText>
        <ContactActions equal websiteUrl={offer.websiteUrl} phone={offer.contactPhone} />
        <Pressable
          accessibilityRole="link"
          onPress={() => router.navigate({ pathname: '/perks', params: { brand: name, cat: '', sort: '', kind: '' } })}
          style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
        >
          <AppText style={styles.ctaText}>{t('brand_spotlight_cta')}</AppText>
          <DirectionalIcon name="chevronEnd" size={16} color={colors.brand} strokeWidth={2} />
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { marginTop: 28, borderRadius: 24, borderCurve: 'continuous', backgroundColor: '#F4F5F7', overflow: 'hidden' },
  banner: { height: 140, overflow: 'hidden', backgroundColor: '#EEF2F7' },
  // Half of the 56pt tile hangs over the banner's lower edge, centred.
  logoSeam: { alignItems: 'center', height: 28, marginTop: -28 },
  body: { alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 40, paddingBottom: 20 },
  bodyPlain: { paddingTop: 20 },
  name: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.heading, textAlign: 'center' },
  cta: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 44, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: '#CBD5E1', backgroundColor: 'rgba(255,255,255,0.7)', ...webOnly({ cursor: 'pointer' }) },
  ctaText: { fontSize: 15, fontWeight: '700', color: colors.heading },
  pressed: { opacity: 0.6 },
})
