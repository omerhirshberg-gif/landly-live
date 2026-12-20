import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { declaresOversizedBody, InvalidImageError, MAX_UPLOAD_REQUEST_BYTES, reencodeUpload } from '@/lib/storage/sanitizeUpload'
import { BANNER_MAX_EDGE, LOGO_MAX_EDGE, MAX_UPLOAD_BYTES } from '@/lib/images/crop'

const jpeg = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 0, g: 56, b: 184 } } }).jpeg({ quality: 90 }).toBuffer()
const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()

describe('reencodeUpload: the server decodes every admin upload and stores only its own re-encode', () => {
  it('re-encodes a real banner JPEG, keeping its size and its type', async () => {
    const out = await reencodeUpload(await jpeg(1600, 900), 'image/jpeg', 'banner')
    const meta = await sharp(out).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 1600, height: 900 })
  })

  it('keeps a logo a PNG with its transparency', async () => {
    const out = await reencodeUpload(await png(512, 256), 'image/png', 'logo')
    const meta = await sharp(out).metadata()
    expect(meta).toMatchObject({ format: 'png', width: 512, height: 256, hasAlpha: true })
  })

  it('refuses bytes that only start like a JPEG', async () => {
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('<?php system($_GET["c"]); ?>'.repeat(20))])
    await expect(reencodeUpload(fake, 'image/jpeg', 'banner')).rejects.toBeInstanceOf(InvalidImageError)
  })

  it('refuses a real image of another type than it claims', async () => {
    await expect(reencodeUpload(await png(64, 64), 'image/jpeg', 'banner')).rejects.toBeInstanceOf(InvalidImageError)
  })

  it('drops anything appended after the image (a polyglot tail never reaches the bucket)', async () => {
    const tail = Buffer.from('PAYLOAD-AFTER-EOI')
    const out = await reencodeUpload(Buffer.concat([await jpeg(320, 180), tail]), 'image/jpeg', 'banner')
    expect(out.includes(tail)).toBe(false)
  })

  it('fits a source larger than the browser would send down to the same edge, never upscaling a small one', async () => {
    const big = await sharp(await reencodeUpload(await jpeg(3000, 1000), 'image/jpeg', 'banner')).metadata()
    expect(Math.max(big.width!, big.height!)).toBe(BANNER_MAX_EDGE)
    const logo = await sharp(await reencodeUpload(await png(2048, 2048), 'image/png', 'logo')).metadata()
    expect(logo.width).toBe(LOGO_MAX_EDGE)
    const small = await sharp(await reencodeUpload(await jpeg(200, 100), 'image/jpeg', 'banner')).metadata()
    expect(small.width).toBe(200)
  })
})

describe('the upload route', () => {
  const route = readFileSync('app/api/admin/uploads/route.ts', 'utf8')

  it('refuses a body declared over the cap before parsing it', () => {
    expect(declaresOversizedBody(String(MAX_UPLOAD_REQUEST_BYTES + 1))).toBe(true)
    expect(declaresOversizedBody(String(MAX_UPLOAD_BYTES))).toBe(false)
    expect(declaresOversizedBody(null)).toBe(false)
    expect(MAX_UPLOAD_REQUEST_BYTES).toBeLessThan(4.5 * 1024 * 1024)
    expect(route.indexOf("declaresOversizedBody(request.headers.get('content-length'))")).toBeLessThan(route.indexOf('request.formData()'))
    expect(route.indexOf('requireAdminAuth(request)')).toBeLessThan(route.indexOf('declaresOversizedBody('))
  })

  it('stores the re-encoded bytes, never the raw upload, and answers 415 for an unreadable file', () => {
    expect(route).toContain("bytes = await reencodeUpload(raw, type, logo ? 'logo' : 'banner')")
    expect(route).toContain('uploadLogo(bytes, type) : await uploadBanner(bytes)')
    expect(route).not.toMatch(/upload(?:Logo|Banner)\(raw/)
    expect(route).toMatch(/InvalidImageError\) return NextResponse\.json\(\{ error: 'The file is not a readable image\.' \}, \{ status: 415 \}\)/)
  })
})
