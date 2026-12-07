import { describe, expect, it } from 'vitest'
import { redemptionLabelKey } from '@/lib/offers/raayonitRegions'
import { redemptionCalloutKey, redemptionTagKey } from '@/lib/offers/redemption'
import { RAAYONIT_BOOKING_LINE } from '@/lib/offers/contact'
import { withHotelChannel, withoutSectionBlurb } from '@/lib/inventory/raayonitHotelChannel'
import { translations } from '@/lib/i18n/translations'

const BLURB = 'בבתי המלון והארחה יש להיכנס למידע הנוסף בעמודה השמאלית טרם ההזמנה, ישנן מלונות שההזמנות יבוצעו דרך חברת רעיונית בלבד.'
const NOTE = 'ההזמנות יבוצעו דרך חברת רעיונית בלבד ובכפוף לאישור.'

describe('hotel booking label', () => {
  it('the card, the tag and the page say the same for each channel', () => {
    for (const [channel, method] of [['raayonit', 'advance_booking'], ['direct', 'phone_booking'], ['mixed', 'advance_booking']] as const) {
      const offer = { redemptionMethod: method, redemptionModes: ['in_store'], bookingChannel: channel } as never
      const key = redemptionLabelKey(offer)
      expect(redemptionTagKey(offer)).toBe(key)
      expect(redemptionCalloutKey(method, channel)).toBe(key)
    }
    expect(redemptionLabelKey({ redemptionMethod: 'advance_booking', bookingChannel: 'raayonit' } as never)).toBe('redeem_channel_hotel_raayonit')
    expect(redemptionLabelKey({ redemptionMethod: 'phone_booking', bookingChannel: 'direct' } as never)).toBe('redeem_channel_hotel_direct')
  })
  it('a hotel with no channel stored never reads "By phone" on its card beside "via Raayonit" on its page', () => {
    const offer = { redemptionMethod: 'advance_booking', redemptionModes: ['in_store'] } as never
    expect(redemptionLabelKey(offer)).toBe('redeem_channel_hotel_raayonit')
    expect(redemptionTagKey(offer)).toBe('redeem_channel_hotel_raayonit')
    expect(redemptionCalloutKey('advance_booking')).toBe('redeem_channel_hotel_raayonit')
    expect(redemptionLabelKey({ redemptionMethod: 'phone_booking' } as never)).toBe('raayonit_badge_phone')
  })
  it('the labels and the booking button exist in all five languages', () => {
    for (const lang of ['en', 'he', 'ru', 'fr', 'es'] as const) {
      const t = translations[lang] as Record<string, string>
      for (const k of ['redeem_channel_hotel_raayonit', 'redeem_channel_hotel_direct', 'redeem_channel_hotel_mixed', 'hotel_call_raayonit', 'phone_ext']) expect(t[k], `${lang}.${k}`).toBeTruthy()
      expect(t.phone_ext).toContain('{ext}')
    }
    expect(RAAYONIT_BOOKING_LINE.href).toBe('tel:+97239223392,4')
  })
})

describe('hotel booking channel from notes', () => {
  it('the section blurb never decides; a venue note does', () => {
    expect(withHotelChannel({ restrictions: [BLURB], branches: [{ name: 'a', address: 'x' }] as never }).bookingChannel).toBe('direct')
    expect(withHotelChannel({ restrictions: [BLURB, NOTE], branches: [{ name: 'a', address: 'x' }] as never }).bookingChannel).toBe('raayonit')
    expect(withHotelChannel({ restrictions: [NOTE], branches: [{ name: 'a', address: 'x', bookingChannel: 'direct' }, { name: 'b', address: 'y' }] as never }).bookingChannel).toBe('mixed')
  })
  it('drops the blurb from the fine print and the same line from each translation', () => {
    expect(withoutSectionBlurb(`- ${NOTE}`, {})).toBeNull()
    const out = withoutSectionBlurb(`- ${BLURB}\n- ${NOTE}`, { en: '- Blurb\n- Note', ru: 'one line only' })!
    expect(out.he).toBe(`- ${NOTE}`)
    expect(out.translated).toEqual({ en: '- Note', ru: null })
    expect(withoutSectionBlurb(`- ${BLURB}`, { en: '- Blurb' })).toEqual({ he: '', translated: { en: null } })
  })
})
