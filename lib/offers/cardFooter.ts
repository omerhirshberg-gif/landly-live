import type { Lang, TranslationKey } from '../i18n/translations'
import { redemptionCardLabelKey } from './raayonitRegions'

// A business card shows "Details" only when the word fits beside the redemption label. Cards of one list must agree, so each holds the
// width of the list's longest label (web and native ChainTile): the word then fits on all of them or on none.
// The widths are px at 12px, measured in the site's font. A label wider than its entry is still shown whole.
export const CARD_LABEL_WIDTHS: Record<Lang, Partial<Record<TranslationKey, number>>> = {
  he: { raayonit_badge_online: 73, raayonit_badge_phone: 75, raayonit_badge_in_store: 67, raayonit_card_hotel_raayonit: 58, raayonit_card_hotel_direct: 50, raayonit_card_hotel_mixed: 52 },
  en: { raayonit_badge_online: 38, raayonit_badge_phone: 55, raayonit_badge_in_store: 46, raayonit_card_hotel_raayonit: 71, raayonit_card_hotel_direct: 51, raayonit_card_hotel_mixed: 85 },
  ru: { raayonit_badge_online: 46, raayonit_badge_phone: 76, raayonit_badge_in_store: 69, raayonit_card_hotel_raayonit: 89, raayonit_card_hotel_direct: 74, raayonit_card_hotel_mixed: 102 },
  fr: { raayonit_badge_online: 46, raayonit_badge_phone: 80, raayonit_badge_in_store: 67, raayonit_card_hotel_raayonit: 71, raayonit_card_hotel_direct: 57, raayonit_card_hotel_mixed: 71 },
  es: { raayonit_badge_online: 46, raayonit_badge_phone: 70, raayonit_badge_in_store: 54, raayonit_card_hotel_raayonit: 77, raayonit_card_hotel_direct: 69, raayonit_card_hotel_mixed: 82 },
}

/** The label width every card of this list holds. */
export function cardFooterWidth(offers: readonly Parameters<typeof redemptionCardLabelKey>[0][], lang: Lang): number {
  return Math.max(0, ...offers.map((offer) => CARD_LABEL_WIDTHS[lang]?.[redemptionCardLabelKey(offer)] ?? 0))
}
