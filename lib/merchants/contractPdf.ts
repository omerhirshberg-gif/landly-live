import 'server-only'
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { AGREEMENT_COPY, agreementSections } from './agreementText'
import type { PaymentTerms } from './terms'
import { fontSegments, visualRuns } from './pdfText'
import { hebrewBold, hebrewRegular, latinBold, latinRegular } from './fonts/notoSansHebrew'

export type ContractLang = 'en' | 'he'

export interface ContractInput {
  lang: ContractLang
  contractId: string
  businessName: string
  legalName: string
  legalEntityType: string
  taxIdLast4: string
  signatoryName: string
  signatoryRole: string
  commissionRate: number
  paymentTerms: PaymentTerms
  signedAt: Date
  signerIp: string
  userAgent: string
  signaturePng: Uint8Array
  signaturePngSha256: string
}

const INK = rgb(0.043, 0.106, 0.239)
const MUTED = rgb(0.39, 0.45, 0.55)
const BRAND = rgb(0, 0.22, 0.72)

interface Fonts { heR: PDFFont; laR: PDFFont; heB: PDFFont; laB: PDFFont }

// The line in drawing order, each piece with the font that has its characters.
function pieces(fonts: Fonts, line: string, rtl: boolean, bold: boolean) {
  return visualRuns(line, rtl).flatMap((run) => fontSegments(run.text))
    .map((part) => ({ text: part.text, font: part.kind === 'he' ? (bold ? fonts.heB : fonts.heR) : (bold ? fonts.laB : fonts.laR) }))
}

function runWidth(fonts: Fonts, line: string, rtl: boolean, size: number, bold: boolean) {
  return pieces(fonts, line, rtl, bold).reduce((sum, part) => sum + part.font.widthOfTextAtSize(part.text, size), 0)
}

// Draws one already-wrapped line; right-aligned from `x` for Hebrew, left-aligned for English.
function drawLine(page: PDFPage, fonts: Fonts, line: string, x: number, y: number, size: number, rtl: boolean, bold = false, color = INK) {
  const width = runWidth(fonts, line, rtl, size, bold)
  let cursor = rtl ? x - width : x
  for (const { text, font } of pieces(fonts, line, rtl, bold)) {
    page.drawText(text, { x: cursor, y, size, font, color })
    cursor += font.widthOfTextAtSize(text, size)
  }
}

function wrap(fonts: Fonts, text: string, maxWidth: number, size: number, rtl: boolean): string[] {
  const lines: string[] = []
  let current = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word
    if (current && runWidth(fonts, candidate, rtl, size, false) > maxWidth) {
      lines.push(current)
      current = word
    } else current = candidate
  }
  if (current) lines.push(current)
  return lines
}

/** A4 signed agreement with the commercial terms, the signature and its audit trail. */
export async function renderContractPdf(input: ContractInput): Promise<Uint8Array> {
  const copy = AGREEMENT_COPY[input.lang]
  const rtl = input.lang === 'he'
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const embed = (b64: string) => pdf.embedFont(Buffer.from(b64, 'base64'), { subset: true })
  const fonts: Fonts = { heR: await embed(hebrewRegular), laR: await embed(latinRegular), heB: await embed(hebrewBold), laB: await embed(latinBold) }
  pdf.setTitle(`${copy.title} — ${input.businessName}`)
  pdf.setProducer('GoLandly')
  pdf.setCreationDate(input.signedAt)

  const W = 595.28, H = 841.89, M = 56
  let page = pdf.addPage([W, H])
  const edge = rtl ? W - M : M
  const maxWidth = W - 2 * M
  let y = H - M

  page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: BRAND })
  drawLine(page, fonts, 'GOLANDLY', edge, y - 8, 11, rtl, true, BRAND)
  y -= 40
  drawLine(page, fonts, copy.title, edge, y, 22, rtl, true)
  y -= 14
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: rgb(0.85, 0.88, 0.92) })
  y -= 28

  // A new page when what comes next wouldn't clear the signature record at the foot of this one.
  const room = (height: number) => {
    if (y - height >= M + 70) return
    page = pdf.addPage([W, H])
    y = H - M
  }
  agreementSections(input.lang, input).forEach(([heading, body], index) => {
    const lines = wrap(fonts, body, maxWidth, 10, rtl)
    room(16 + lines.length * 14)
    drawLine(page, fonts, `${index + 1}. ${heading}`, edge, y, 11.5, rtl, true)
    y -= 16
    for (const line of lines) {
      drawLine(page, fonts, line, edge, y, 10, rtl)
      y -= 14
    }
    y -= 8
  })

  room(135)
  y -= 6
  const sigW = 150, sigH = 60
  const image = await pdf.embedPng(input.signaturePng)
  const scale = Math.min(sigW / image.width, sigH / image.height)
  page.drawImage(image, { x: rtl ? W - M - image.width * scale : M, y: y - sigH, width: image.width * scale, height: image.height * scale })
  y -= sigH + 6
  page.drawLine({ start: { x: M, y }, end: { x: M + 200, y }, thickness: 0.6, color: MUTED })
  y -= 16
  const date = input.signedAt.toISOString().slice(0, 10)
  for (const line of [`${copy.sign}: ${input.signatoryName}`, `${copy.capacity}: ${input.signatoryRole} · ${copy.entity[input.legalEntityType] ?? ''}`, `${copy.date}: ${date}`]) {
    drawLine(page, fonts, line, edge, y, 10.5, rtl)
    y -= 15
  }

  // The record of who signed, from where and what they signed.
  let ty = M + 58
  drawLine(page, fonts, copy.trail, edge, ty, 8, rtl, true, MUTED)
  for (const line of [
    `${copy.id}: ${input.contractId}`, `${copy.ip}: ${input.signerIp}`, `${copy.ua}: ${input.userAgent.slice(0, 90)}`, `${copy.hash}: ${input.signaturePngSha256}`,
  ]) {
    ty -= 11
    drawLine(page, fonts, line, edge, ty, 7, rtl, false, MUTED)
  }
  return pdf.save()
}
