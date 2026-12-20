import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

// The app resolves @shared/* to ../lib (tsconfig paths, metro.config.js); the root vitest config doesn't.
vi.mock('@shared/offers/dealImage', () => import('@/lib/offers/dealImage'))
const { secureImageUrl } = await import('../src/lib/imageSource')
// raayonitBrandImages.ts require()s 230 bundled pictures, which only Metro can load. The real module is evaluated
// with each require() swapped for a marker naming its file (and its one import pointed at the real imageSource).
const source = readFileSync('landly-mobile/src/lib/raayonitBrandImages.ts', 'utf8')
  .replace(/require\('[^']*\/([^'/]+)'\)/g, "({ bundled: '$1' })")
  .replace("from './imageSource'", `from '${resolve('landly-mobile/src/lib/imageSource.ts')}'`)
const copy = join(mkdtempSync(join(tmpdir(), 'landly-brand-images-')), 'raayonitBrandImages.ts')
writeFileSync(copy, source)
const { badgeLogoLink, brandImageSource, bundledBrandImage } = (await import(/* @vite-ignore */ copy)) as typeof import('../src/lib/raayonitBrandImages')
const read = (p: string) => readFileSync(`landly-mobile/src/${p}`, 'utf8')

describe('no localhost or relative link reaches an <Image> on a device', () => {
  it('never turns a development host into a web link', () => {
    for (const raw of [
      'http://localhost:3000/images/unknown.png',
      'https://localhost/x.jpg',
      'http://127.0.0.1:3000/a.png',
      'http://0.0.0.0:3000/a.png',
      'http://[::1]:3000/a.png',
      'http://192.168.1.20:3000/a.png',
      'http://10.0.2.2:3000/a.png',
      'http://172.20.0.5/a.png',
      'http://my-mac.local:3000/a.png',
      '//localhost:3000/a.png',
      '/images/raayonit-brands/does-not-exist.png',
      'images/foo.png',
    ]) expect(secureImageUrl(raw), raw).toBe('')
    // Real hosts still pass, upgraded to https.
    expect(secureImageUrl('http://firebasestorage.googleapis.com/v0/b/x/o/a.jpg')).toBe('https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg')
    expect(secureImageUrl('https://localhost.example.com/a.jpg')).toBe('https://localhost.example.com/a.jpg')
    expect(secureImageUrl('https://172.15.0.1/a.jpg')).toBe('https://172.15.0.1/a.jpg')
  })

  it('resolves a bundled brand image stored with any origin, localhost included, to the bundled asset', () => {
    for (const raw of [
      'http://localhost:3000/images/raayonit-brands/231.png',
      '/images/raayonit-brands/231.png',
      'images/raayonit-brands/231.PNG?v=3',
      'https://www.golandly.com/images/raayonit-brands/231.png',
      'https://dev.golandly.com/images/raayonit-brands/231.jpg',
    ]) expect(brandImageSource(raw), raw).toEqual({ bundled: '231.png' })
    expect(brandImageSource('http://localhost:3000/images/raayonit/super-tav-multi-chain.jpg')).toEqual({ bundled: 'super-tav-multi-chain.jpg' })
  })

  it('gives null, not a dead link, for a relative or localhost path that is not bundled', () => {
    expect(brandImageSource('http://localhost:3000/images/raayonit-brands/99999.png')).toBeNull()
    expect(brandImageSource('/uploads/logo.png')).toBeNull()
    expect(bundledBrandImage('http://localhost:3000/images/raayonit-brands/99999.png')).toBeNull()
    expect(brandImageSource('https://cdn.example.com/a.png')).toEqual({ uri: 'https://cdn.example.com/a.png' })
  })

  it('hands MerchantBadge a fetchable link or one of our bundled paths, never a raw localhost value', () => {
    expect(badgeLogoLink('http://localhost:3000/images/raayonit-brands/231.png')).toBe('http://localhost:3000/images/raayonit-brands/231.png')
    expect(bundledBrandImage(badgeLogoLink('http://localhost:3000/images/raayonit-brands/231.png'))).toEqual({ bundled: '231.png' })
    expect(badgeLogoLink('http://localhost:3000/uploads/logo.png')).toBeNull()
    expect(badgeLogoLink('/logo.png')).toBeNull()
    expect(badgeLogoLink('  ')).toBeNull()
    expect(badgeLogoLink('http://x.co.il/logo.png')).toBe('https://x.co.il/logo.png')
  })

  it('routes every call site through the resolvers (cards, offer detail, chains, purchase surfaces)', () => {
    expect(read('components/OfferHero.tsx')).toContain('const badgeLogo = badgeLogoLink(state.badgeLogo)')
    expect(read('components/BrandSpotlight.tsx')).toContain('const logoUri = badgeLogoLink(hero.badgeLogo)')
    for (const f of ['components/BrandStrip.tsx', 'components/ChainTile.tsx', 'components/LiveChainTile.tsx']) {
      expect(read(f), f).toContain('brandImageSource(')
      expect(read(f), f).not.toContain('{ uri: secureImageUrl(')
    }
    expect(read('lib/logoHero.ts')).toContain('return brandImageSource(hero.logoUrl) ?? ISSUER_LOGO')
    // No call site falls back to the raw stored value after secureImageUrl.
    for (const f of ['components/OfferHero.tsx', 'components/BrandSpotlight.tsx']) expect(read(f), f).not.toMatch(/secureImageUrl\([^)]*\) \|\| /)
  })
})
