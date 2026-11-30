#!/usr/bin/env node
// Builds docs/GOLANDLY_ARCHITECTURE.pdf from hand-laid-out inline SVG diagrams (content mirrors docs/ARCHITECTURE.md).
// Uses the locally installed Google Chrome in headless mode; no extra dependencies.
// Usage: node scripts/generate-architecture-pdf.mjs [--html-only] [--out <pdf>] [--tmp <dir>]
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
const OUT = resolve(arg('--out', resolve(root, 'docs/GOLANDLY_ARCHITECTURE.pdf')))
const TMP = resolve(arg('--tmp', resolve(tmpdir(), 'landly-arch-pdf')))
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const PAGE_W = 1500
const PAGE_H = 1040
const FONT = "Manrope, Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif"
const MONO = "'SF Mono', Menlo, Consolas, monospace"

// ---- palette -------------------------------------------------------------------------------------------------
const P = {
  blue:     { fill: '#E7EFFD', stroke: '#9DBBF2', arrow: '#3566C8', ink: '#16294D' },
  amber:    { fill: '#FFF3D9', stroke: '#E9C066', arrow: '#B87A06', ink: '#4A3306' },
  coral:    { fill: '#FDE7E2', stroke: '#F0A194', arrow: '#CC4B36', ink: '#4F1A12' },
  teal:     { fill: '#DDF3F1', stroke: '#76C9C4', arrow: '#14918B', ink: '#0C3F3C' },
  sage:     { fill: '#E6F3E3', stroke: '#9BC993', arrow: '#44903A', ink: '#1C3B17' },
  lavender: { fill: '#ECE7FA', stroke: '#B8A9EA', arrow: '#7253CC', ink: '#2B1C5C' },
}
const INK = '#1B2433'
const MUTED = '#5B6577'
const GRID = '#E4E2DC'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const warnings = []
// Rough width estimate used only to flag text that could overflow its box (the visual pass is the real check).
const textW = (s, size, bold = false, mono = false) => s.length * size * (mono ? 0.61 : bold ? 0.6 : 0.545)

// ---- svg builder ---------------------------------------------------------------------------------------------
class Svg {
  constructor(w, h) { this.w = w; this.h = h; this.parts = []; this.colors = new Set() }
  add(s) { this.parts.push(s) }
  marker(color) { this.colors.add(color); return `url(#ah-${color.slice(1)})` }

  container(x, y, w, h, title, { fill = '#FAF9F6', stroke = GRID, end = false } = {}) {
    this.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`)
    this.add(`<text x="${end ? x + w - 20 : x + 20}" y="${y + 29}" text-anchor="${end ? 'end' : 'start'}" font-size="12" font-weight="800" letter-spacing="1.3" fill="${MUTED}">${esc(title)}</text>`)
  }

  // A node: pastel rounded rect, bold title, muted detail lines. `mono` marks detail lines that are code identifiers.
  node(x, y, w, h, tone, title, lines = [], { mono = [], align = 'start', titleSize = 15.5 } = {}) {
    const c = P[tone]
    this.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.5"/>`)
    const lh = 17
    const blockH = 20 + lines.length * lh
    let ty = y + (h - blockH) / 2 + 15
    const tx = align === 'middle' ? x + w / 2 : x + 16
    const anchor = align === 'middle' ? 'middle' : 'start'
    if (textW(title, titleSize, true) > w - 28) warnings.push(`title overflow: "${title}" (${Math.round(textW(title, titleSize, true))} > ${w - 28})`)
    this.add(`<text x="${tx}" y="${ty}" font-size="${titleSize}" font-weight="800" fill="${c.ink}" text-anchor="${anchor}">${esc(title)}</text>`)
    lines.forEach((ln, i) => {
      const isMono = mono.includes(i)
      const size = isMono ? 11.5 : 12.5
      if (textW(ln, size, false, isMono) > w - 28) warnings.push(`line overflow: "${ln}" in "${title}" (${Math.round(textW(ln, size, false, isMono))} > ${w - 28})`)
      this.add(`<text x="${tx}" y="${ty + 21 + i * lh}" font-size="${size}" fill="${isMono ? c.ink : MUTED}" ${isMono ? `font-family="${MONO}" opacity="0.88"` : ''} text-anchor="${anchor}">${esc(ln)}</text>`)
    })
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, r: x + w, b: y + h }
  }

  // Orthogonal arrow along `pts` with rounded corners and a sharp head.
  arrow(pts, tone, { dashed = false, width = 2.2 } = {}) {
    const color = P[tone].arrow
    const R = 12
    let d = `M ${pts[0][0]} ${pts[0][1]}`
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i - 1]
      const [cx, cy] = pts[i]
      if (i < pts.length - 1) {
        const [nx, ny] = pts[i + 1]
        const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy)
        const r = Math.min(R, l1 / 2, l2 / 2)
        const ax = cx - ((cx - px) / l1) * r, ay = cy - ((cy - py) / l1) * r
        const bx = cx + ((nx - cx) / l2) * r, by = cy + ((ny - cy) / l2) * r
        d += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`
      } else d += ` L ${cx} ${cy}`
    }
    this.add(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${dashed ? 'stroke-dasharray="7 6"' : ''} marker-end="${this.marker(color)}"/>`)
  }

  // Label with a white halo. anchor: 'above' (centred above a horizontal line), 'right'/'left' (beside a vertical line), 'at' (centred on point).
  label(x, y, lines, tone, anchor = 'above') {
    const color = P[tone].arrow
    const size = 12.5, lh = 15
    const n = lines.length
    lines.forEach((ln, i) => {
      if (textW(ln, size, true) > 130) warnings.push(`label long: "${ln}"`)
      let tx = x, ta = 'middle', ty
      if (anchor === 'above') ty = y - 8 - (n - 1 - i) * lh
      else if (anchor === 'below') ty = y + 16 + i * lh
      else { ty = y - ((n - 1) * lh) / 2 + i * lh + 4; if (anchor === 'right') { tx = x + 10; ta = 'start' } else if (anchor === 'left') { tx = x - 10; ta = 'end' } }
      this.add(`<text x="${tx}" y="${ty}" font-size="${size}" font-weight="800" text-anchor="${ta}" fill="${color}" stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${esc(ln)}</text>`)
    })
  }

  text(x, y, s, { size = 13, weight = 400, fill = MUTED, anchor = 'start', mono = false, ls } = {}) {
    this.add(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${mono ? `font-family="${MONO}"` : ''} ${ls ? `letter-spacing="${ls}"` : ''}>${esc(s)}</text>`)
  }

  toString() {
    const defs = [...this.colors].map((c) => `<marker id="ah-${c.slice(1)}" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto"><path d="M 0 1 L 11.5 6 L 0 11 L 3 6 Z" fill="${c}"/></marker>`).join('')
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" font-family="${FONT}"><defs>${defs}</defs>${this.parts.join('')}</svg>`
  }
}

// ---- page 1: system topology ---------------------------------------------------------------------------------
function topology() {
  const s = new Svg(PAGE_W, 1000)
  const TOP = 118, HEADER = 46, REGION = 512, GAP = 14
  const cols = { clients: [62, 215], security: [402, 250], core: [777, 285], ext: [1187, 250] }
  const regionY = TOP + HEADER
  const contH = HEADER + REGION + 18
  const rows = (n) => { const h = (REGION - (n - 1) * GAP) / n; return Array.from({ length: n }, (_, i) => [regionY + i * (h + GAP), h]) }

  s.text(62, 52, 'GoLandly system topology', { size: 28, weight: 800, fill: INK })
  s.text(62, 78, 'One repository, three surfaces, one Firebase project per environment. Every server call to Firestore, Auth and Storage goes through getAdminDb() / getAdminAuth() / getAdminBucket().', { size: 13.5 })

  s.container(cols.clients[0], TOP, cols.clients[1], contH, 'CLIENT APPS')
  s.container(cols.security[0], TOP, cols.security[1], contH, 'SECURITY, AUTH & GUARDS', { fill: '#FFFBF1', stroke: '#F1E2B9' })
  s.container(cols.core[0], TOP, cols.core[1], contH, 'CORE SERVICES  (VERCEL)')
  s.container(cols.ext[0], TOP, cols.ext[1], HEADER + (REGION - GAP - 73.7) * 0 + 5 * 73.7 + 4 * GAP + 18, 'EXTERNAL INTEGRATIONS')

  // clients
  const cr = rows(3)
  const clientNodes = [
    ['Native app', ['landly-mobile/', 'Expo 57 · iOS, Android', 'Biometric app lock'], [0]],
    ['Web app', ['Next.js App Router', 'Mobile web + desktop web', '5 languages, Hebrew RTL'], []],
    ['Admin console', ['app/admin/**', 'Password session, throttle', 'Raayonit review, payouts'], [0]],
  ].map(([t, l, m], i) => s.node(cols.clients[0] + 20, cr[i][0], cols.clients[1] - 40, cr[i][1], 'blue', t, l, { mono: m }))

  // security
  const sr = rows(5)
  const sec = [
    ['envGuard.ts', ['DEV / PROD project mismatch', 'fails at Firebase init', 'landly-dev ≠ landly-be752'], [], 'amber'],
    ['Firebase Auth', ['verifyIdToken, checkRevoked', 'Email, Google, Apple sign-in', 'Sign out of all devices'], [], 'amber'],
    ['Passkeys (WebAuthn)', ['register + login routes', 'One-time challenges with TTL', 'Relying party from env'], [], 'amber'],
    ['019 + WhatsApp OTP', ['SMS for +972 numbers (019)', 'WhatsApp Graph API elsewhere', 'Salted hash, 5 attempts'], [], 'amber'],
    ['Durable rate limiting', ['rateLimits/* fixed windows', 'Admin login throttle', 'Cron + webhook secrets'], [], 'amber'],
  ].map(([t, l, m, tone], i) => s.node(cols.security[0] + 20, sr[i][0], cols.security[1] - 40, sr[i][1], tone, t, l, { mono: m }))

  // core: six rows; externals align with rows 0..4
  const kr = rows(6)
  const coreX = cols.core[0] + 20, coreW = cols.core[1] - 40
  const coreNodes = [
    ['API routes', ['app/api/** · Bearer ID token', 'Account, admin, public, auth'], [0], 'teal'],
    ['Commerce & ledger engine', ['initiate · settle · claim', 'inventoryVouchers state machine'], [0], 'coral'],
    ['Wallet pass builder', ['Apple .pkpass signing', 'Google Wallet class + save link'], [], 'coral'],
    ['Scheduled crons & sync', ['vercel.json: release, daily, costs', 'raayonit-sync at 04:00 Jerusalem'], [], 'lavender'],
    ['Translation & geo services', ['Cloud Translation on offer save', 'Places + reverse geocode, TTL cache'], [], 'teal'],
    ['Catalog cache & public API', ['offersCache.server.ts', 'GET /api/public/offers (SWR)'], [1], 'teal'],
  ].map(([t, l, m, tone], i) => s.node(coreX, kr[i][0], coreW, kr[i][1], tone, t, l, { mono: m }))

  // external
  const extX = cols.ext[0] + 20, extW = cols.ext[1] - 40
  const ext = [
    ['SMS · WhatsApp · email', ['OTP codes and email receipts'], 'sage'],
    ['Tranzila', ['Hosted fields, notify webhook', 'Dev sandbox when no terminal'], 'sage'],
    ['Apple & Google Wallet', ['Pass types, issuer, signing keys'], 'sage'],
    ['Raayonit', ['Print page + live directory', 'Gift-card network, 230+ chains'], 'sage'],
    ['Google Cloud APIs', ['Cloud Translation v3', 'Maps Places + Geocoding'], 'sage'],
  ].map(([t, l, tone], i) => s.node(extX, kr[i][0], extW, kr[i][1], tone, t, l))

  // horizontal arrows across the gaps
  const midY = regionY + REGION / 2
  const c0 = clientNodes
  s.arrow([[cols.clients[0] + cols.clients[1], midY], [cols.security[0], midY]], 'blue')
  s.label((cols.clients[0] + cols.clients[1] + cols.security[0]) / 2, midY, ['Authenticates', '& guards'], 'blue')
  s.arrow([[cols.security[0] + cols.security[1], midY], [cols.core[0], midY]], 'amber')
  s.label((cols.security[0] + cols.security[1] + cols.core[0]) / 2, midY, ['Verified', 'requests'], 'amber')

  const out = [
    [0, 'API routes', ['Sends OTP', '& receipts'], 'teal'],
    [1, '', ['Checkout', '& claim'], 'coral'],
    [2, '', ['Generates', 'passes'], 'coral'],
    [3, '', ['Syncs 230+', 'chains'], 'lavender'],
    [4, '', ['Translates', '& geocodes'], 'teal'],
  ]
  for (const [i, , lab, tone] of out) {
    const y = coreNodes[i].cy
    s.arrow([[coreNodes[i].r, y], [extX, y]], tone)
    s.label((cols.core[0] + cols.core[1] + cols.ext[0]) / 2, y, lab, tone)
  }
  // cache serves clients (return path, drawn as a dashed line along the bottom of the security lane is avoided; stated in label instead)
  s.text(extX, kr[5][0] + 20, 'Caching tier serves clients', { size: 12.5, weight: 800, fill: P.teal.arrow })
  s.text(extX, kr[5][0] + 38, 'without touching Firestore per', { size: 12.5, fill: MUTED })
  s.text(extX, kr[5][0] + 55, 'request (60 s edge, 24 h client).', { size: 12.5, fill: MUTED })

  // data layer
  const DY = 790, DH = 175
  s.container(62, DY, 1375, DH, 'FIREBASE  (ONE PROJECT PER ENVIRONMENT)', { end: true })
  const nx = DY + 44, nh = DH - 44 - 18
  const fs = s.node(82, nx, 770, nh, 'lavender', 'Cloud Firestore', ['Server-only collections: orders, vouchers, inventory ledger, passkeys, rateLimits, offers, businessChanges', 'Security Rules deny by default; Admin SDK reached only through getAdminDb()', 'Composite indexes + TTL policies deployed to both projects'], { mono: [] })
  const st = s.node(872, nx, 250, nh, 'lavender', 'Cloud Storage', ['Media and uploads', 'storage.rules', 'getAdminBucket()'], { mono: [] })
  const env = s.node(1142, nx, 275, nh, 'amber', 'Environment isolation', ['DEV landly-dev: local, Preview', 'PROD landly-be752: Production', 'envGuard blocks any crossover'])

  // vertical arrows into the data layer
  const coreBottom = TOP + contH
  s.arrow([[cols.clients[0] + 110, TOP + contH], [cols.clients[0] + 110, nx]], 'blue', { dashed: true })
  s.label(cols.clients[0] + 110, (TOP + contH + nx) / 2, ['Rules-checked', 'reads'], 'blue', 'right')
  s.arrow([[cols.security[0] + 125, TOP + contH], [cols.security[0] + 125, nx]], 'amber')
  s.label(cols.security[0] + 125, (TOP + contH + nx) / 2, ['Stores credentials', '& throttles'], 'amber', 'right')
  s.arrow([[810, coreBottom], [810, nx]], 'lavender')
  s.label(810, (coreBottom + nx) / 2, ['Reads / writes via', 'getAdminDb()'], 'lavender', 'right')
  s.arrow([[1000, coreBottom], [1000, nx]], 'lavender')
  s.label(1000, (coreBottom + nx) / 2, ['Uploads & serves', 'media'], 'lavender', 'right')

  // legend
  const ly = 988
  const items = [['blue', 'Client apps'], ['amber', 'Security, auth, guards'], ['coral', 'Core commerce & ledger'], ['teal', 'Caching & API layer'], ['sage', 'External integrations'], ['lavender', 'Firestore, Storage, crons']]
  let lx = 62
  for (const [tone, name] of items) {
    s.add(`<rect x="${lx}" y="${ly - 12}" width="16" height="16" rx="5" fill="${P[tone].fill}" stroke="${P[tone].stroke}" stroke-width="1.5"/>`)
    s.text(lx + 24, ly + 1, name, { size: 12.5 })
    lx += 24 + textW(name, 12.5) + 22
  }
  s.text(1437, ly + 1, 'Dashed: rules-checked client reads', { size: 12.5, anchor: 'end' })
  return s.toString()
}

// ---- page 2: flows -------------------------------------------------------------------------------------------
const GRIDX = (i, w = 150, gap = 104, x0 = 40) => x0 + i * (w + gap)

function checkoutFlow() {
  const s = new Svg(1420, 380)
  const W = 160, H = 104, rowA = 20, rowB = 250, hB = 104
  const X = (i) => 10 + i * (W + 90)
  const n = [
    s.node(X(0), rowA, W, H, 'blue', 'Consumer', ['Web or native app', 'Firebase ID token']),
    s.node(X(1), rowA, W, H, 'coral', 'Checkout', ['/payments/initiate', 'Pending order, frozen', 'terminal + amount']),
    s.node(X(2), rowA, W, H, 'sage', 'Tranzila', ['Hosted card fields', 'Notify webhook +', 'confirm route']),
    s.node(X(3), rowA, W, H, 'coral', 'Claim', ['claimOfferForOrder', 'One Firestore txn', 'Idempotent replays'], { mono: [0] }),
    s.node(X(4), rowA, W, H, 'lavender', 'Order + voucher', ['Order number via', 'orderCounter/{0..9}', 'Voucher issued']),
    s.node(X(5), rowA, W, H, 'sage', 'Wallet passes', ['Apple .pkpass', 'Google Wallet', 'Add from voucher']),
  ]
  const ledger = s.node(X(1), rowB, X(3) + W - X(1), hB, 'lavender', 'Distributed ledger: inventoryProducts / inventoryVouchers', ['IN_STOCK → RESERVED (15-min hold, max 3 per member) → SOLD → DELIVERED', 'Append-only voucherEvents; random candidate order; aggregation counts, no hot counter doc', 'Sharded counters: orderCounter/{0..9}, offers/{id}/claimShards/{0..9}'])
  const cron = s.node(X(0), rowB, W, hB, 'lavender', 'Release cron', ['inventory-release', 'Every 5 minutes', 'Frees held codes'])
  const note = s.node(X(4), rowB, X(5) + W - X(4), hB, 'amber', 'Why settlement is safe', ['Replays of one notification find the order settled', 'and change nothing. No email or network call runs', 'inside the transaction.'])

  const cy = rowA + H / 2
  const hz = (a, b, tone, lab) => { s.arrow([[a.r, cy], [b.x, cy]], tone); s.label((a.r + b.x) / 2, cy, lab, tone) }
  hz(n[0], n[1], 'blue', ['Starts', 'checkout'])
  hz(n[1], n[2], 'coral', ['Pays by', 'card'])
  hz(n[2], n[3], 'sage', ['Verified', 'charge'])
  hz(n[3], n[4], 'coral', ['Writes', 'order'])
  hz(n[4], n[5], 'lavender', ['Generates', 'passes'])
  // checkout -> ledger (reserve), claim -> ledger (mint)
  const rx = n[1].cx
  s.arrow([[rx, n[1].b], [rx, ledger.y]], 'coral')
  s.label(rx, (n[1].b + ledger.y) / 2, ['Reserves', '15-min hold'], 'coral', 'right')
  const cx3 = n[3].cx
  s.arrow([[cx3, n[3].b], [cx3, ledger.y]], 'coral')
  s.label(cx3, (n[3].b + ledger.y) / 2, ['Reserves', '& mints'], 'coral', 'right')
  s.arrow([[cron.r, rowB + hB / 2], [ledger.x, rowB + hB / 2]], 'lavender')
  s.label((cron.r + ledger.x) / 2, rowB + hB / 2, ['Releases', 'holds'], 'lavender')
  return s.toString()
}

function syncFlow() {
  const s = new Svg(1420, 380)
  const W = 160, H = 104, rowA = 20, rowB = 250
  const X = (i) => 10 + i * (W + 90)
  const n = [
    s.node(X(0), rowA, W, H, 'sage', 'Raayonit source', ['Print page (truth)', 'Live directory', 'Gift-card network']),
    s.node(X(1), rowA, W, H, 'coral', 'Daily sync', ['raayonitDailySync', 'raayonitCatalogSync', 'Cron, 04:00 Jerusalem'], { mono: [0, 1] }),
    s.node(X(2), rowA, W, H, 'amber', 'Description rules', ['Majority text (>50%)', 'is the description;', 'outliers keep a', 'branch note']),
    s.node(X(3), rowA, W, H, 'sage', 'Cloud Translation', ['he · en · ru · fr · es', 'Only changed text', 'Names protected']),
    s.node(X(4), rowA, W, H, 'lavender', 'Firestore offers', ['Cards + stored', 'translations,', 'terms, notes']),
    s.node(X(5), rowA, W, H, 'teal', 'Catalog cache', ['offersCache.server', 'unstable_cache, tag', 'Single-flight'], { mono: [0] }),
  ]
  const chg = s.node(X(1), rowB, W, H, 'lavender', 'businessChanges', ['Added, returned,', 'removed: PENDING', 'Never auto-applied'])
  const adm = s.node(X(2), rowB, W, H, 'amber', 'Admin approval', ['Publish known brand', 'Stage unknown draft', 'Soft-archive removals'])
  const cli = s.node(X(5), rowB, W, H, 'blue', 'Clients', ['Web + native app', 'offersStore SWR', '24 h local copy'])

  const cy = rowA + H / 2
  const hz = (a, b, tone, lab) => { s.arrow([[a.r, cy], [b.x, cy]], tone); s.label((a.r + b.x) / 2, cy, lab, tone) }
  hz(n[0], n[1], 'sage', ['Syncs 230+', 'chains'])
  hz(n[1], n[2], 'coral', ['Diffs &', 'settles'])
  hz(n[2], n[3], 'amber', ['Sends', 'text'])
  hz(n[3], n[4], 'sage', ['Stores', '5 langs'])
  hz(n[4], n[5], 'lavender', ['Reads in', 'pages'])
  s.arrow([[n[1].cx, n[1].b], [n[1].cx, chg.y]], 'coral')
  s.label(n[1].cx, (n[1].b + chg.y) / 2, ['Records', 'the diff'], 'coral', 'right')
  s.arrow([[chg.r, rowB + H / 2], [adm.x, rowB + H / 2]], 'lavender')
  s.label((chg.r + adm.x) / 2, rowB + H / 2, ['Reviews', 'changes'], 'lavender')
  // admin approval -> offers: right along row B gap, then up into offers
  const ay = rowB + H / 2
  s.arrow([[adm.r, ay], [n[4].cx, ay], [n[4].cx, n[4].b]], 'amber')
  s.label((adm.r + n[4].cx) / 2, ay, ['Publishes', '& archives'], 'amber')
  s.arrow([[n[5].cx, n[5].b], [n[5].cx, cli.y]], 'teal')
  s.label(n[5].cx, (n[5].b + cli.y) / 2, ['Caches', '& serves'], 'teal', 'right')
  return { svg: s.toString() }
}

// ---- page 3 tables -------------------------------------------------------------------------------------------
const collections = [
  ['Member data', 'users, vouchers, orders, users/{uid}/pushTokens, sessions', 'Owner reads, server-only sensitive fields'],
  ['Order internals', 'orders/{id}/internal', 'Server-only'],
  ['Public catalogue', 'offers, businesses', 'Read per rules, writes via Admin routes'],
  ['Auth state', 'passkeys, webauthnChallenges, phoneVerifications, signupEmailVerifications, adminLoginThrottle, rateLimits', 'Server-only, TTL on expiry'],
  ['Counters and caches', 'orderCounter, apiUsageStats, geoCache, system_config', 'Server-only, sharded'],
  ['Inventory ledger', 'suppliers, inventoryProducts, inventoryVouchers, importBatches, voucherEvents, reconciliationRuns, businessChanges, inventoryAlerts, raayonit_sync_logs', 'Server-only, transitions.ts only'],
  ['Finance and merchants', 'merchantInvites, businessFinancials, businessContracts, payoutBatches, adminAuditLog', 'Server-only'],
  ['Messaging', 'whatsappInbound, whatsappConversations, newsletter_*, prelaunch_*', 'Server-only, TTL on expiry'],
]
const envRows = [
  ['DEV', 'landly-dev', 'Local next dev, local Expo, Vercel Preview', 'Sandbox payments allowed'],
  ['PROD', 'landly-be752', 'Vercel Production, store builds', 'Real Tranzila terminal only'],
]
const guards = [
  ['Deploy target', 'envGuard classifies production, preview, local, unchecked'],
  ['Project match', 'Local may not use PROD; Preview must use DEV; Production must use PROD'],
  ['Config consistency', 'Bucket and auth domain must belong to the configured project'],
  ['Admin credentials', 'Service-account project must match the target'],
  ['Caches', 'Client offer cache keyed by Firebase project'],
  ['Parity', 'Indexes, TTL policies and rules deploy to both projects together'],
]
const crons = [
  ['/api/cron/inventory-release', 'Every 5 min', 'Release expired holds'],
  ['/api/cron/whatsapp-idle', 'Every 5 min', 'Idle conversation sweep'],
  ['/api/cron/inventory-daily', '05:00 UTC', 'Expire, alert, remind'],
  ['/api/cron/raayonit-sync', '01:00 + 02:00 UTC', 'Runs at 04:00 Jerusalem'],
  ['/api/cron/monthly-costs-report', '05:00 UTC, 1st', 'Usage and cost email'],
]
const dirs = [
  ['app/', 'Next.js pages and API routes (api/payments, cron, admin, wallet, auth)'],
  ['components/', 'UI by area: home, landing, offers, checkout, admin, ui'],
  ['lib/', 'Domain logic, shared with the app as @shared/*'],
  ['lib/firebase/', 'admin.ts, envGuard.ts, offersCache.server.ts'],
  ['lib/payments/', 'initiate, settle, claimOfferForOrder, Tranzila, order numbers'],
  ['lib/inventory/', 'ledger/ state machine, suppliers/, Raayonit catalog + sync'],
  ['lib/auth/', 'OTP, passkeys (webauthn/), rate limits, session revocation'],
  ['landly-mobile/', 'Expo app: src/app, src/auth, locales, eas.json'],
  ['scripts/', 'Operational scripts, DEV-targeted unless named promote-*'],
  ['tests/', 'unit/, inventory/, emulator/, fixtures/'],
  ['docs/', 'ARCHITECTURE.md, store release, wallet and payment setup'],
  ['firestore.rules · storage.rules', 'Security Rules, default deny'],
  ['firebase.indexes.json', 'Composite indexes + TTL field overrides'],
  ['vercel.json · next.config.js', 'Cron schedules; headers, redirects, env inlining'],
]

const table = (head, rows, { mono = [] } = {}) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${mono.includes(i) ? 'mono' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`

// ---- html ----------------------------------------------------------------------------------------------------
function html() {
  const flow2 = syncFlow()
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>GoLandly Architecture</title>
<style>
@page { size: ${PAGE_W}px ${PAGE_H}px; margin: 0 }
* { box-sizing: border-box }
html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { font-family: ${FONT}; color: ${INK} }
.page { width: ${PAGE_W}px; height: ${PAGE_H}px; position: relative; overflow: hidden; background: #FDFCFA; page-break-after: always; break-after: page }
.page:last-child { page-break-after: auto; break-after: auto }
.foot { position: absolute; left: 62px; right: 62px; bottom: 16px; display: flex; justify-content: space-between; font-size: 11.5px; color: ${MUTED} }
.head { padding: 40px 62px 0 }
.head h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.01em }
.head p { margin: 8px 0 0; font-size: 13.5px; color: ${MUTED}; max-width: 1200px; line-height: 1.5 }
.flow { padding: 0 40px; position: relative }
.flowtitle { padding: 0 62px; display: flex; align-items: baseline; gap: 14px; margin: 26px 0 6px }
.flowtitle b { font-size: 18px; font-weight: 800 }
.flowtitle span { font-size: 13px; color: ${MUTED} }
.sep { margin: 14px 62px 0; border-top: 1.5px solid ${GRID} }
.cols3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 28px; padding: 22px 62px 0 }
.cols3 h2 { font-size: 12px; letter-spacing: 1.3px; text-transform: uppercase; color: ${MUTED}; font-weight: 800; margin: 0 0 8px }
.cols3 h2.second { margin-top: 20px }
table { width: 100%; border-collapse: collapse; font-size: 12.8px; line-height: 1.42; background: #fff; border: 1.5px solid ${GRID}; border-radius: 12px; overflow: hidden }
th { text-align: left; font-size: 10.8px; letter-spacing: .6px; text-transform: uppercase; color: ${MUTED}; background: #F4F2EC; padding: 7px 9px; font-weight: 800 }
td { padding: 7px 10px; border-top: 1px solid #EEECE6; vertical-align: top }
td:first-child { font-weight: 800; white-space: nowrap }
td.mono { font-family: ${MONO}; font-size: 11.6px }
.pill { display: inline-block; padding: 1px 8px; border-radius: 99px; font-size: 11px; font-weight: 800 }
.dev { background: ${P.sage.fill}; color: ${P.sage.ink}; border: 1px solid ${P.sage.stroke} }
.prod { background: ${P.coral.fill}; color: ${P.coral.ink}; border: 1px solid ${P.coral.stroke} }
</style></head><body>
<section class="page">${topology()}<div class="foot"><span>GoLandly architecture · derived from docs/ARCHITECTURE.md</span><span>1 / 3</span></div></section>
<section class="page">
  <div class="head"><h1>Commerce, ledger and catalog flows</h1><p>Two focused flows: how a purchase becomes a voucher exactly once, and how the Raayonit catalog reaches members in five languages.</p></div>
  <div class="flowtitle"><b>1. Idempotent checkout and distributed ledger</b><span>app/api/payments/* · lib/payments/ · lib/inventory/ledger/</span></div>
  <div class="flow">${checkoutFlow()}</div>
  <div class="sep"></div>
  <div class="flowtitle"><b>2. Raayonit catalog sync and multi-language pipeline</b><span>lib/inventory/raayonit* · lib/translate/ · lib/firebase/offersCache.server.ts</span></div>
  <div class="flow">${flow2.svg}</div>
  <div class="foot"><span>GoLandly architecture · derived from docs/ARCHITECTURE.md</span><span>2 / 3</span></div>
</section>
<section class="page">
  <div class="head"><h1>Reference summary</h1><p>Key collections, environment isolation and the monorepo map. DEV (landly-dev) and PROD (landly-be752) never mix; every server call resolves its project through the guarded Admin helpers.</p></div>
  <div class="cols3">
    <div>
      <h2>Key Firestore collections</h2>
      ${table(['Group', 'Collections', 'Access'], collections, { mono: [1] })}
    </div>
    <div>
      <h2>Environment isolation</h2>
      <table><thead><tr><th>Env</th><th>Project</th><th>Runs on</th></tr></thead><tbody>
        <tr><td><span class="pill dev">DEV</span></td><td class="mono" style="white-space:nowrap">landly-dev</td><td>Local next dev, local Expo, Vercel Preview. Sandbox payments allowed.</td></tr>
        <tr><td><span class="pill prod">PROD</span></td><td class="mono" style="white-space:nowrap">landly-be752</td><td>Vercel Production, store builds. Real Tranzila terminal only.</td></tr>
      </tbody></table>
      <h2 class="second">Guards in envGuard.ts</h2>
      ${table(['Check', 'Rule'], guards)}
      <h2 class="second">Scheduled work (vercel.json)</h2>
      ${table(['Route', 'When', 'Purpose'], crons, { mono: [0] })}
    </div>
    <div>
      <h2>Monorepo directory map</h2>
      ${table(['Path', 'Holds'], dirs, { mono: [0] })}
    </div>
  </div>
  <div class="foot"><span>GoLandly architecture · derived from docs/ARCHITECTURE.md</span><span>3 / 3</span></div>
</section>
</body></html>`
}

mkdirSync(TMP, { recursive: true })
const htmlPath = resolve(TMP, 'architecture.html')
writeFileSync(htmlPath, html())
if (warnings.length) console.warn('Layout warnings:\n  ' + warnings.join('\n  '))
if (args.includes('--html-only')) { console.log(htmlPath); process.exit(0) }
if (!existsSync(CHROME)) { console.error('Chrome not found. Set CHROME_PATH.'); process.exit(1) }
mkdirSync(dirname(OUT), { recursive: true })
execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${resolve(TMP, 'profile')}`, `--print-to-pdf=${OUT}`, `file://${htmlPath}`], { stdio: 'inherit' })
console.log(`Wrote ${OUT}`)
