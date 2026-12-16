import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { translations } from '@/lib/i18n/translations'
import { purchaseMeta } from '@/lib/vouchers/purchaseMeta'

const read = (path: string) => readFileSync(path, 'utf8')

describe('launch-pricing disclosure', () => {
  it.each([
    ['he', 'המחירים המוצגים הם מחירי השקה ועשויים להשתנות בעתיד.'],
    ['en', 'Prices shown are introductory launch prices and may change in the future.'],
    ['ru', 'Указанные цены являются стартовыми и могут измениться в будущем.'],
    ['fr', 'Les prix affichés sont des prix de lancement et sont susceptibles d’évoluer.'],
    ['es', 'Los precios mostrados son precios de lanzamiento y pueden cambiar en el futuro.'],
  ] as const)('%s', (lang, text) => {
    expect(translations[lang].raayonit_launch_prices_note).toBe(text)
  })
  it.each([
    'landly-mobile/src/components/RaayonitHero.tsx', 'landly-mobile/src/components/GiftCardBand.tsx', 'landly-mobile/src/components/VariantSelector.tsx',
    'components/raayonit/RaayonitHero.tsx', 'components/home/GiftCardBand.tsx', 'components/offers/VariantSelector.tsx',
  ])('is shown under the values in %s', (path) => {
    expect(read(path)).toContain('<LaunchPriceNote')
  })
  it.each([
    ['landly-mobile/src/components/LaunchPriceNote.tsx', '<LineIcon name="info" size={14} color="#64748B" strokeWidth={1.75} />'],
    ['components/raayonit/LaunchPriceNote.tsx', 'className="mt-[1px] h-[14px] w-[14px] shrink-0 text-[#64748B]" strokeWidth={1.75}'],
  ])('leads with a 14px info icon in %s', (path, icon) => {
    const source = read(path)
    expect(source).toContain(icon)
    expect(source.indexOf(icon)).toBeLessThan(source.indexOf("t('raayonit_launch_prices_note')"))
  })
})

describe('purchase line on My Pass', () => {
  const takenAt = new Date(2026, 11, 16, 14, 32)
  it('shows the order number and the purchase time', () => {
    expect(purchaseMeta({ displayOrderNumber: '#1042', takenAt }, 'en')).toMatch(/^⁦#1042⁩ · 16 Dec 2026,? (at )?14:32$/)
  })
  it('shows what an older voucher has', () => {
    expect(purchaseMeta({ displayOrderNumber: null, takenAt }, 'en')).not.toContain('#')
    expect(purchaseMeta({ displayOrderNumber: '#7', takenAt: null }, 'he')).toBe('⁦#7⁩')
    expect(purchaseMeta({ displayOrderNumber: null, takenAt: null }, 'fr')).toBeNull()
  })
  it.each([
    'landly-mobile/src/components/VoucherPass.tsx', 'landly-mobile/src/components/RedeemedPass.tsx', 'landly-mobile/src/components/PastPass.tsx',
    'components/member/PerksTab.tsx', 'components/member/RedeemedTab.tsx', 'components/member/PastTab.tsx',
  ])('is rendered by %s', (path) => {
    expect(read(path)).toContain('purchaseMeta(voucher, lang)')
  })
})
