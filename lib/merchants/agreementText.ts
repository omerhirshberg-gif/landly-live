import { paymentTermsDays, type PaymentTerms } from './terms'

// The Merchant Services Agreement: one text for the signing page (/business/onboard) and the signed PDF, so a merchant
// signs exactly what they were shown. Pure and client-safe. The wording is a working draft; GoLandly's counsel should
// review it before merchants rely on it. Change AGREEMENT_VERSION with any change of the text.
// `{…}` marks the values filled in per merchant.
export const AGREEMENT_VERSION = '2026-2'

export type AgreementLang = 'en' | 'he'

export interface AgreementValues {
  legalName: string
  taxIdLast4: string
  businessName: string
  commissionRate: number
  paymentTerms: PaymentTerms
}

export const AGREEMENT_COPY = {
  en: {
    title: 'Merchant Services Agreement',
    sections: [
      ['Parties', 'This agreement is between GoLandly (the "Platform") and {legalName} (tax ID ending {taxId}), operating as {businessName} (the "Merchant").'],
      ['Services', 'The Platform lists the Merchant\'s offers to its members and issues vouchers for them. The Merchant honours every valid voucher for the goods or services described in the offer.'],
      ['Commission', 'The Platform keeps a commission of {commission} of the price paid for each voucher the Merchant redeems. The rest is paid to the Merchant.'],
      ['Payment terms', 'Redeemed vouchers are paid out by bank transfer to the account the Merchant provided. Payment timing: {terms}.'],
      ['Consumer cancellations', 'Buyers may cancel a purchase under the Israeli Consumer Protection Law, 5741-1981, including sections 14C and 14C1: while the voucher is unredeemed, within 14 days, or within 4 months for new immigrants, people aged 65 or over and people with disabilities where the purchase involved a conversation; for a service booked for a set date, at least 2 business days before that date. The Platform handles cancellation requests and refunds. The Merchant does not honour a voucher that is cancelled or awaiting cancellation, passes on without delay any cancellation request it receives, and is not paid for a cancelled and refunded voucher.'],
      ['Bank details', 'The Merchant\'s bank details are stored encrypted and used only to pay the Merchant. The Merchant confirms they are accurate and belong to it.'],
      ['Term', 'This agreement starts on signing and continues until either party ends it in writing. Vouchers already sold remain redeemable.'],
    ],
    terms: ['Immediately after redemption', '{n} days after redemption'],
    sign: 'Signed by', capacity: 'Capacity', date: 'Date', trail: 'Signature record', id: 'Contract', ip: 'IP address', ua: 'Device', hash: 'Signature SHA-256',
    entity: { osek_patur: 'Exempt dealer', osek_murshe: 'Licensed dealer', company: 'Company', nonprofit: 'Non-profit' } as Record<string, string>,
  },
  he: {
    title: 'הסכם שירותים לבית עסק',
    sections: [
      ['הצדדים', 'הסכם זה נערך בין GoLandly (״הפלטפורמה״) לבין {legalName} (מספר מזהה המסתיים ב-{taxId}), הפועל/ת כ-{businessName} (״בית העסק״).'],
      ['השירותים', 'הפלטפורמה מציגה את ההצעות של בית העסק לחברים שלה ומנפיקה עבורן שוברים. בית העסק מכבד כל שובר תקף עבור המוצרים או השירותים המתוארים בהצעה.'],
      ['עמלה', 'הפלטפורמה גובה עמלה בשיעור {commission} ממחיר השובר ששולם, בגין כל שובר שבית העסק מימש. יתרת הסכום משולמת לבית העסק.'],
      ['תנאי תשלום', 'שוברים שמומשו משולמים בהעברה בנקאית לחשבון שבית העסק מסר. מועד התשלום: {terms}.'],
      ['ביטול עסקה על ידי צרכן', 'רוכשים רשאים לבטל עסקה לפי חוק הגנת הצרכן, התשמ״א-1981, לרבות סעיפים 14ג ו-14ג1: כל עוד השובר לא מומש, תוך 14 ימים, או תוך 4 חודשים לעולים חדשים, לבני 65 ומעלה ולאנשים עם מוגבלות, כשההתקשרות כללה שיחה; בשירות שנקבע לו מועד, לפחות 2 ימי עסקים לפני המועד. הפלטפורמה מטפלת בבקשות הביטול ובהחזרים. בית העסק לא יכבד שובר שבוטל או שממתין לביטול, יעביר ללא דיחוי כל בקשת ביטול שקיבל, ולא ישולם לו עבור שובר שבוטל והוחזר.'],
      ['פרטי בנק', 'פרטי הבנק של בית העסק נשמרים בהצפנה ומשמשים אך ורק לתשלום לבית העסק. בית העסק מאשר שהם נכונים ושייכים לו.'],
      ['תקופה', 'הסכם זה תקף מיום החתימה ועד שאחד הצדדים יסיים אותו בכתב. שוברים שכבר נמכרו יישארו ניתנים למימוש.'],
    ],
    terms: ['מיד לאחר המימוש', '{n} ימים לאחר המימוש'],
    sign: 'נחתם על ידי', capacity: 'תפקיד', date: 'תאריך', trail: 'רישום החתימה', id: 'חוזה', ip: 'כתובת IP', ua: 'מכשיר', hash: 'SHA-256 של החתימה',
    entity: { osek_patur: 'עוסק פטור', osek_murshe: 'עוסק מורשה', company: 'חברה', nonprofit: 'עמותה' } as Record<string, string>,
  },
}

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')

/** [heading, text] pairs in order, with the merchant's values in place. */
export function agreementSections(lang: AgreementLang, input: AgreementValues): [string, string][] {
  const copy = AGREEMENT_COPY[lang]
  const days = paymentTermsDays(input.paymentTerms)
  const values = {
    legalName: input.legalName, taxId: input.taxIdLast4, businessName: input.businessName,
    commission: `${Number((input.commissionRate * 100).toFixed(2))}%`,
    terms: days === 0 ? copy.terms[0]! : fill(copy.terms[1]!, { n: String(days) }),
  }
  return copy.sections.map(([heading, body]) => [heading!, fill(body!, values)])
}
