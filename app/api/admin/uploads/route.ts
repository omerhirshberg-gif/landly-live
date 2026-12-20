import { NextResponse } from 'next/server'
import { requireAdminAuth } from '@/lib/admin/adminAuth'
import { MAX_UPLOAD_BYTES, uploadImageType } from '@/lib/storage/bannerPath'
import { uploadBanner, uploadLogo } from '@/lib/storage/banners'
import { declaresOversizedBody, InvalidImageError, reencodeUpload } from '@/lib/storage/sanitizeUpload'

// Offer banner and business logo uploads from the admin
// (components/admin/ImageUploadField.tsx). The browser has already re-encoded
// a banner as a JPEG (≤2400px, whole in its own shape, or cropped to 16:9 when
// the admin chose that), or fitted a logo whole into a ≤1024px canvas as a
// lossless PNG (a JPEG for a photo-like one over the cap; an SVG is drawn into
// it, never sent). This refuses a body declared over the cap before parsing
// it, checks the bytes start as one of those types and are small, then decodes
// them in full and stores only its own re-encode (lib/storage/sanitizeUpload.ts:
// a file that merely starts like an image is refused) at banners/{uuid}.jpg or
// (kind=logo) logos/{uuid}.png|jpg. The returned URL goes into the offer's
// imageUrl or the business's logoUrl on save; the routes delete it again when
// it's replaced or its offer or business goes.
// The same in both projects: the bucket comes from the environment.
export async function POST(request: Request) {
  const authError = await requireAdminAuth(request)
  if (authError) return authError

  if (declaresOversizedBody(request.headers.get('content-length'))) {
    return NextResponse.json({ error: 'The image is over 4MB after compression.' }, { status: 413 })
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Missing file.' }, { status: 400 })
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: 'The image is over 4MB after compression.' }, { status: 413 })

  const logo = form?.get('kind') === 'logo'
  const raw = Buffer.from(await file.arrayBuffer())
  const type = uploadImageType(raw)
  if (!type || (!logo && type !== 'image/jpeg')) {
    return NextResponse.json({ error: logo ? 'Only PNG or JPEG logos are accepted.' : 'Only JPEG images are accepted.' }, { status: 415 })
  }

  let bytes: Buffer
  try {
    bytes = await reencodeUpload(raw, type, logo ? 'logo' : 'banner')
  } catch (error) {
    if (error instanceof InvalidImageError) return NextResponse.json({ error: 'The file is not a readable image.' }, { status: 415 })
    throw error
  }

  try {
    const url = logo ? await uploadLogo(bytes, type) : await uploadBanner(bytes)
    return NextResponse.json({ url })
  } catch (error) {
    console.error('Image upload failed', error)
    return NextResponse.json({ error: 'The upload failed. Try again.' }, { status: 502 })
  }
}
