import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { translations } from '@/lib/i18n/translations'

const MOBILE = 'landly-mobile'
const read = (path: string) => readFileSync(`landly-mobile/src/${path}`, 'utf8')

describe('native Home header', () => {
  const home = read('app/(tabs)/index.tsx')

  it('is just the avatar and the welcome, with no tagline', () => {
    expect(home).not.toContain("t('deals_title')")
    expect(home).toContain('<Avatar uri={photoURL} initials={initials} size={header.avatar} />')
    expect(home).toContain("t('home_welcome').replace('{name}', firstName)")
  })

  it('sits close under the safe area without a second gap', () => {
    // TabScreen owns the top safe-area inset and the brand bar (tabHeaderParity.test.ts).
    expect(home).toContain('<TabScreen>')
    expect(read('components/TabScreen.tsx')).toContain("<SafeAreaView style={styles.safe} edges={['top']}>")
    expect(home).toMatch(/<ScreenTitleRow\s+style=\{styles\.greetingSlot\}/)
    expect(home).toContain('greetingSlot: { marginBottom: header.gap }')
  })
})

describe('native tab headers share one rhythm', () => {
  const TABS = ['index', 'perks', 'raayonit', 'wallet', 'profile']

  it('fixes the header metrics in the theme', () => {
    expect(read('theme.ts')).toContain('export const header = { top: 12, row: 48, gap: 16, avatar: 48, action: 44 } as const')
    const row = read('components/ScreenTitleRow.tsx')
    expect(row).toContain("row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: header.row }")
    expect(row).toContain('<AppText accessibilityRole="header" style={[type.screenTitle, styles.title]}>')
  })

  it.each(TABS)('(tabs)/%s starts header.top under the safe area, in the shared title row', (tab) => {
    const source = read(`app/(tabs)/${tab}.tsx`)
    expect(source).toContain('<ScreenTitleRow')
    expect(source).toMatch(/content: \{ paddingHorizontal: 16, paddingTop: header\.top,/)
    expect(source).not.toMatch(/accessibilityRole="header" style=\{(\[)?type\.screenTitle/)
  })

  it('keeps the Settings gear a 44pt target at the end of the Profile title row', () => {
    const profile = read('app/(tabs)/profile.tsx')
    // The gear is in the top brand bar now (TabHeader), in the same 44pt box as the heart; the title row is just the title.
    expect(profile).toMatch(/<ScreenTitleRow\s+title=\{t\('nav_profile'\)\}\s+style=\{styles\.header\}\s*\/>/)
    expect(profile).not.toContain('settings_gear_label')
    expect(read('components/SettingsHeaderButton.tsx')).toContain('button: { width: header.action, height: header.action,')
  })
})

describe('native My Pass header', () => {
  const wallet = read('app/(tabs)/wallet.tsx')

  it('titles the screen My Pass, with no Member Dashboard label or repeated welcome', () => {
    expect(wallet).not.toContain("t('dash_label')")
    expect(wallet).not.toContain('dash_welcome')
    expect(wallet).toContain("<ScreenTitleRow title={t('pass_screen_title')} style={styles.titleRow} />")
  })

  it('spaces the title group, stats and tabs header.gap apart', () => {
    expect(wallet).toContain('header: { marginBottom: header.gap, gap: 0 }')
    expect(wallet).toContain("identity: { marginBottom: header.gap, alignItems: 'flex-start', gap: 10 }")
  })

  it('keeps the customer-type badge and the stats right under the title', () => {
    const title = wallet.indexOf("t('pass_screen_title')")
    const badge = wallet.indexOf('<SegmentBadge')
    const stats = wallet.indexOf('<DashboardStats')
    expect(title).toBeGreaterThan(0)
    expect(badge).toBeGreaterThan(title)
    expect(stats).toBeGreaterThan(badge)
  })

  it('reads My Pass in English and השוברים שלי in Hebrew', () => {
    expect(translations.en.pass_screen_title).toBe('My Pass')
    expect(translations.he.pass_screen_title).toBe('השוברים שלי')
    for (const lang of Object.keys(translations) as (keyof typeof translations)[]) expect(translations[lang].pass_screen_title).toBeTruthy()
  })
})

describe('native back button', () => {
  const button = read('components/GlassBackButton.tsx')

  it('is glass on iOS and a tonal Material circle with a ripple on Android', () => {
    expect(button).toContain('<BlurView tint="systemChromeMaterial"')
    expect(button).toContain("borderWidth: hairline, borderColor: 'rgba(255, 255, 255, 0.5)'")
    expect(button).toContain('android_ripple={{ color: colors.border, borderless: true, radius: 24 }}')
    expect(button).toContain('colors.surfaceContainer')
  })

  it('falls back to a solid circle if the blur fails to render', () => {
    expect(button).toContain('static getDerivedStateFromError()')
    expect(button).toMatch(/<GlassFallback>\s*<BlurView/)
  })

  it('is a 42pt circle in a 48pt target whose chevron mirrors in Hebrew', () => {
    expect(button).toContain('const SIZE = 42')
    expect(button).toContain('target: { width: 48, height: 48')
    expect(button).toContain('name="chevronStart"')
    expect(button).toContain('<DirectionalIcon')
  })

  it('backs every settings header and the category screen', () => {
    expect(read('components/ScreenHeader.tsx')).toContain("<GlassBackButton label={t('settings_back')} onPress={() => (onBack ? onBack() : goBack(fallback))} />")
    expect(read('app/category/[category].tsx')).toContain("<GlassBackButton label={t('cats_detail_back')} onPress={goBack} />")
  })
})

describe('native Home', () => {
  const home = read('app/(tabs)/index.tsx')

  it('always leads with the pass card, which opens My Pass as one button', () => {
    expect(home).toContain('<ActivePassCard count={activeCount} onPress={openPass} />')
    const card = read('components/ActivePassCard.tsx')
    expect(card).toContain('styles.passCard')
    expect(card).toContain('onPress={onPress}')
    expect(card).toContain("t('home_pass_cta')")
    expect(card).toContain('styles.perforation')
    expect(card).toContain("{count ?? '–'}")
    expect(home).not.toContain('<Button ')
  })

  it('orders the pass, then a row for every GoLandly category; no Raayonit gift card, chain rail or logo wall', () => {
    const at = ['<ActivePassCard', "case 'category'"].map((s) => home.indexOf(s))
    expect(at.every((i) => i > -1)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const gone of ['<GiftCardBand', '<RaayonitCategoryRail', '<BrandLogoWall']) expect(home).not.toContain(gone)
  })

  it('shows only categories that hold a real perk; with none, the category photo rail, the live Raayonit chains and one calm note replace the placeholder rows', () => {
    expect(home).toContain('buildHomeCategorySlots(located)')
    expect(home).toContain('homeIsEmpty(categoryGroups)')
    expect(home).toContain("group.slots.some((slot) => slot.kind === 'offer')")
    expect(home).toContain('placeholders={0}')
    expect(home).not.toContain('HOME_SLOT_COUNT')
    for (const row of ['<CategoryPhotoRail onSelect={openCategory} />', '<LiveChainsSection offers={chainsPreview} chainCount={chainCount} />', '<RaayonitBanner />', "t('perks_browse_categories')"]) expect(home).toContain(row)
    // One hairline between the available-now rail and the categories; no "on their way" note.
    expect(home).toContain("{ key: 'divider', type: 'divider' }")
    expect(home).not.toContain('PerksSoonCard')
    expect(home).not.toContain('<ProductsSection')
  })

  it('has one source for its catalog, shared with the website', () => {
    expect(home).toContain("from '@shared/home/categoryRails'")
    expect(home).not.toContain('buildCategoryRails')
    expect(home).not.toContain('<CategoryOfferRail')
    expect(home).not.toContain('CURATED_COUNT')
  })
})

describe('native Raayonit Card tab', () => {
  it('is the third of five tabs on the native and web bars, shown only while Raayonit display is on', () => {
    const native = read('app/(tabs)/_layout.tsx')
    // Web and Android render the shared JS tab bar.
    expect(read('app/(tabs)/_layout.web.tsx')).toContain('<JsTabsLayout')
    const web = read('components/tabs/JsTabsLayout.tsx')
    for (const layout of [native, web]) {
      const order = ['"index"', '"perks"', '"raayonit"', '"wallet"', '"profile"'].map((name) => layout.indexOf(`name=${name}`))
      expect(order.every((i) => i > -1)).toBe(true)
      expect([...order].sort((a, b) => a - b)).toEqual(order)
      expect(layout).not.toContain('name="wishlist"')
    }
    expect(native).toContain("sf={{ default: 'creditcard', selected: 'creditcard.fill' }} md=\"credit_card\"")
    expect(native).toContain('{raayonit && (')
    expect(web).toContain('href: raayonit ? undefined : null')
  })

  it('keeps the saved perks one tap from the tab headers, on a screen of their own', () => {
    expect(read('components/WishlistHeaderButton.tsx')).toContain("router.push('/wishlist')")
    expect(read('app/wishlist.tsx')).toContain('<ScreenHeader fallback="/" />')
    // The tab replaces the heart that used to end the Perks search row.
    const perks = read('app/(tabs)/perks.tsx')
    expect(perks).not.toContain('WishlistButton')
    // Search, then the location button (the Location sheet), then Filter & sort.
    expect(perks).toMatch(/<PerksSearchField [^>]*\/>\s*\{!landlyEmpty && <NearMeButton [^>]*\/>\}\s*\{!landlyEmpty && <FilterSheet/)
  })
})

describe('native navigation buttons', () => {
  const nav = read('components/NavigationButtons.tsx')

  it('draws Waze and Google Maps as a pair of 44pt icon links with their official marks', () => {
    expect(nav).toContain("row: { flexDirection: 'row', gap: 8")
    expect(nav).toContain('width: 44,')
    expect(nav).toContain('height: 44,')
    expect(nav).toContain("accessibilityLabel={t('offer_nav_waze')}")
    expect(nav).toContain("accessibilityLabel={t('offer_nav_google')}")
    expect(nav).toContain("require('../../assets/icons/waze.webp')")
    expect(nav).toContain("require('../../assets/icons/google-maps.webp')")
    expect(nav).toContain('icon: { width: 32, height: 32 }')
    for (const file of ['assets/icons/waze.webp', 'assets/icons/google-maps.webp', '../public/icons/waze.webp', '../public/icons/google-maps.webp']) {
      expect(existsSync(join(MOBILE, file))).toBe(true)
    }
  })
})

describe('native offer screen heart', () => {
  it('is the glass heart floating over the hero, with the discount ribbon on the picture and only the saving in the price row', () => {
    const screen = read('app/offer/[offerId].tsx')
    const layout = read('components/OfferHero.tsx')
    const heart = read('components/GlassHeartButton.tsx')
    expect(layout).toContain('<GlassHeartButton size={CONTROL}')
    expect(layout).toContain('<GlassShareButton size={CONTROL}')
    expect(heart).toContain('<BlurView tint="systemChromeMaterial"')
    expect(heart).toContain('borderWidth: hairline')
    expect(heart).toContain("borderColor: 'rgba(255, 255, 255, 0.6)'")
    expect(heart).toContain('color={saved ? colors.heart : colors.heading}')
    expect(screen).toMatch(/badges=\{[\s\S]*?styles\.ribbon[\s\S]*?details=\{details\}/)
  })
})

describe('native offer card', () => {
  const card = read('components/OfferCard.tsx')

  it('leads with a full-width hero carrying the badge and the discount, the price row below', () => {
    expect(card).not.toContain('height: 130')
    // The hero (components/DealMedia.tsx); the discount ribbon is tied to the hero's top end corner.
    // Sized from the slot's known width on the first pass (minus the card's border), recycled by the perk's id.
    expect(card).toContain("<DealMedia image={image} recyclingKey={offer.id} width={width ? width - CARD_BORDER * 2 : undefined} category={offer.category} logo={heroLogo} logoSmall={heroLogoIsFallback(offer)} ratio={variant === 'carousel' ? 16 / 9 : HERO_RATIO} maxHeight={HERO_MAX_HEIGHT}>")
    // 2:1 capped at 172pt on the feeds (16:9 in the carousel's slot, same cap); the offer screen's hero stays 16:9.
    expect(card).toContain('const HERO_MAX_HEIGHT = 172')
    expect(read('components/DealMedia.tsx')).toContain('ratio = 16 / 9')
    expect(read('components/DealMedia.tsx')).toContain("frame: { zIndex: 1, width: '100%', alignSelf: 'stretch' }")
    expect(card).toContain('<View style={styles.ribbon}>')
    expect(card).toContain('borderTopEndRadius: 15')
    expect(card).toContain('{`-${discount}%`}')
    const price = card.indexOf('styles.priceRow')
    expect(card.indexOf('styles.ribbon')).toBeLessThan(price)
    expect(card.slice(price)).not.toContain('<View style={styles.ribbon}>')
  })
})
