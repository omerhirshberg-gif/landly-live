import sharp from 'sharp'
import { BANNER_MAX_EDGE, LOGO_MAX_EDGE, MAX_UPLOAD_BYTES } from '../images/crop'

// The admin upload route's second line of defence (app/api/admin/uploads/route.ts). The browser has already
// re-encoded the picture (lib/images/compressImage.ts), and the route has checked its first bytes, but a
// hand-made request could still carry a file that only starts like a JPEG or PNG. So the server decodes it
// in full with sharp (already used server-side for the wallet passes and the Raayonit images, so it runs on
// Vercel's Node runtime) and stores only what it re-encodes itself: whatever trails or hides in the original
// (metadata, a polyglot payload) is gone, and a file that doesn't decode is refused. The re-encode keeps the
// browser's choices: a banner stays a JPEG at quality 92 (one step above the browser's 90, so the second pass
// costs no visible detail), a logo a lossless PNG with its transparency (or a JPEG for a photo-like one).
// Never upscaled; a source larger than the browser would have sent is fitted down to the same edge.

export class InvalidImageError extends Error {}

/** A request body larger than this is refused before it's parsed: the file cap plus room for the multipart envelope. */
export const MAX_UPLOAD_REQUEST_BYTES = MAX_UPLOAD_BYTES + 256 * 1024

/** More pixels than any upload the browser prepares (2400 x 2400), with a wide margin; stops a decompression bomb. */
const MAX_INPUT_PIXELS = 40_000_000

export type UploadKind = 'banner' | 'logo'
export type UploadImageType = 'image/jpeg' | 'image/png'

export async function reencodeUpload(bytes: Buffer, type: UploadImageType, kind: UploadKind): Promise<Buffer> {
  const format = type === 'image/png' ? 'png' : 'jpeg'
  try {
    const image = sharp(bytes, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
    const meta = await image.metadata()
    if (meta.format !== format || !meta.width || !meta.height) throw new InvalidImageError('The bytes are not the image they claim to be.')
    const maxEdge = kind === 'logo' ? LOGO_MAX_EDGE : BANNER_MAX_EDGE
    const fitted = image.resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
    // Metadata (EXIF, ICC comments, XMP) is dropped by default; the browser has already applied any rotation.
    const out = format === 'png'
      ? await fitted.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
      : await fitted.jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer()
    if (out.length === 0) throw new InvalidImageError('The image is empty.')
    return out
  } catch (error) {
    if (error instanceof InvalidImageError) throw error
    throw new InvalidImageError('The image could not be decoded.')
  }
}

/** Whether the request declares a body larger than the route accepts (no header: decided after parsing, by the file's size). */
export function declaresOversizedBody(contentLength: string | null): boolean {
  const declared = Number(contentLength ?? 0)
  return Number.isFinite(declared) && declared > MAX_UPLOAD_REQUEST_BYTES
}
