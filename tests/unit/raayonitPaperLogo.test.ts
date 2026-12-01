import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { makeLogo, paperToTransparent } from '@/lib/inventory/raayonitImageUtils'

// A mark on a light paper tone (SORA SPA's logo is printed on textured cream, about RGB 239,230,225) instead of white.
const card = async (field: string, mark = '#5B8A5F') => sharp({ create: { width: 200, height: 200, channels: 3, background: field } })
  .composite([{ input: await sharp({ create: { width: 80, height: 80, channels: 3, background: mark } }).png().toBuffer(), top: 60, left: 60 }]).png().toBuffer()
const alphaAt = async (png: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return data[(y * info.width + x) * 4 + 3]!
}

describe('a logo on a light paper tone', () => {
  it('keys the paper out like white, keeps the mark opaque and trims to it', async () => {
    const out = await paperToTransparent(await card('#EFE6E1'))
    const m = await sharp(out).metadata()
    expect([m.width, m.height]).toEqual([80, 80])
    expect(await alphaAt(out, 40, 40)).toBe(255)
  })
  it('goes through makeLogo the same way: a transparent field, not a cream square', async () => {
    // Two marks at opposite corners, so the trimmed box still has paper along most of its border (as a ring and a wordmark do).
    const dot = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#5B8A5F' } }).png().toBuffer()
    const art = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#EFE6E1' } }).composite([{ input: dot, top: 40, left: 40 }, { input: dot, top: 140, left: 140 }]).png().toBuffer()
    const out = await makeLogo(art)
    expect((await sharp(out).metadata()).hasAlpha).toBe(true)
  })
  it('leaves a dark or coloured field alone (a badge is part of the logo)', async () => {
    for (const field of ['#1E293B', '#D9473B']) {
      const src = await card(field, '#FFFFFF')
      expect(await paperToTransparent(src)).toBe(src)
    }
  })
})
