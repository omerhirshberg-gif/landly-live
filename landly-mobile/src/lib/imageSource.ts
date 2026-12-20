// How the app loads a perk card's two pictures (DealMedia.tsx). What each
// image is, and which goes where, is shared with the website
// (lib/offers/dealImage.ts).

export { badgeLogoUri, businessInitial, dealImageRole, type DealImageRole } from '@shared/offers/dealImage'

/** The file name of one of our bundled Raayonit brand images in a link or path (any host or none, a leading slash or not, a query or hash), lower-cased; null when it is not one. */
export function brandImageFile(raw: string | null | undefined): string | null {
  const m = (raw ?? '').trim().match(/(?:^|\/)images\/raayonit-brands\/([\w-]+\.(?:png|jpe?g|webp))(?:[?#]|$)/i)
  return m ? m[1]!.toLowerCase() : null
}

/** The file name of one of the site's own bundled offer pictures (…/images/raayonit/{file}: the multi-chain offer's), same rules as brandImageFile. */
export function siteImageFile(raw: string | null | undefined): string | null {
  const m = (raw ?? '').trim().match(/(?:^|\/)images\/raayonit\/([\w-]+\.(?:png|jpe?g|webp))(?:[?#]|$)/i)
  return m ? m[1]!.toLowerCase() : null
}

/**
 * A development machine's host (the dev site's http://localhost:3000, a LAN address, a .local name): a link stored
 * with one is no picture a phone can fetch, so it never becomes a web link (a bundled brand path in it is resolved
 * first, by raayonitBrandImages.ts).
 */
const DEV_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|[\w-]+\.local)(?::\d+)?$/i

/**
 * The link as the device can load it: https only (iOS blocks plain http: no ATS exception in app.json), with spaces and
 * non-ASCII characters (Hebrew paths) percent-encoded. A bundled brand image is not a web link: see useDealImage.
 * A relative path, or a link to a development host (localhost, a LAN address), is no web link: ''.
 */
export function secureImageUrl(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  const host = value.match(/^(?:https?:)?\/\/([^/?#]+)/i)?.[1]?.replace(/^[^@]*@/, '')
  if (host && DEV_HOST.test(host)) return ''
  let url = ''
  if (/^https:\/\//i.test(value)) url = value
  else if (/^http:\/\//i.test(value)) url = `https://${value.slice('http://'.length)}`
  // Protocol-relative links load over https; anything else isn't a web image.
  else if (value.startsWith('//')) url = `https:${value}`
  else return ''
  // encodeURI leaves an already-encoded link alone except for '%', so only links that still need it are touched.
  return /[^\x21-\x7e]/.test(url) ? encodeURI(url) : url
}
