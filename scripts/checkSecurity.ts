/**
 * Release gate for a handful of mistakes that are cheap to detect and expensive to ship.
 *
 *   npx tsx scripts/checkSecurity.ts        exits 1 and lists what failed
 *
 * Static only: it reads files in the working tree, makes no network calls and never prints a matched value.
 * tests/unit/securityGate.test.ts runs the same checks under vitest.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export interface Finding {
  check: string
  detail: string
}

const TOKEN_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Meta access token', /(?<![A-Za-z0-9+/])EAA[A-Za-z0-9]{100,}(?![A-Za-z0-9+/])/],
  ['Resend API key', /(?<![A-Za-z0-9_])re_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}(?![A-Za-z0-9])/],
  ['GitHub token', /(?<![A-Za-z0-9_])(?:ghp|gho|ghs)_[A-Za-z0-9]{36}(?![A-Za-z0-9])/],
  ['Stripe live key', /(?<![A-Za-z0-9_])sk_live_[A-Za-z0-9]{20,}/],
  ['Slack token', /(?<![A-Za-z0-9_])xox[bp]-[0-9]{8,}-[A-Za-z0-9-]{20,}/],
  ['private key', /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----(?:\\n|\s)+[A-Za-z0-9+/]{60,}/],
]

// Test fixtures hold throwaway keys on purpose; the fonts are megabytes of base64.
const SCAN_EXCLUDED = [/^tests\//, /^lib\/merchants\/fonts\//, /(^|\/)package-lock\.json$/]
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|json|ya?ml|md|txt|html|rules|sh|toml|env|example|plist|xml)$/
const MAX_BYTES = 5 * 1024 * 1024

/** Tracked files plus new ones that aren't ignored: what the next commit could contain. */
function repoFiles(root: string): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return [...new Set(out.split('\0').filter(Boolean))].filter((file) => {
    const path = join(root, file)
    return existsSync(path) && statSync(path).isFile()
  })
}

function textOf(root: string, file: string): string | null {
  const path = join(root, file)
  if (!TEXT_FILE.test(file) || statSync(path).size > MAX_BYTES) return null
  return readFileSync(path, 'utf8')
}

export function findHardcodedSecrets(root: string, files = repoFiles(root)): Finding[] {
  const findings: Finding[] = []
  for (const file of files) {
    if (SCAN_EXCLUDED.some((pattern) => pattern.test(file))) continue
    const text = textOf(root, file)
    if (text === null) continue
    for (const [name, pattern] of TOKEN_PATTERNS) {
      const match = pattern.exec(text)
      if (match) findings.push({ check: 'hardcoded-secret', detail: `${name} in ${file}:${text.slice(0, match.index).split('\n').length}` })
    }
  }
  return findings
}

// NEXT_PUBLIC_* and EXPO_PUBLIC_* are compiled into what every visitor downloads.
const PUBLIC_SECRET = /\b(?:NEXT|EXPO)_PUBLIC_[A-Z0-9_]*(?:SECRET|PRIVATE|PASSWORD|ACCESS_TOKEN|SERVICE_ACCOUNT)[A-Z0-9_]*/g

export function findPublicSecrets(root: string, files = repoFiles(root)): Finding[] {
  const findings: Finding[] = []
  const envFiles = ['.env', '.env.local', 'landly-mobile/.env', 'landly-mobile/.env.local'].filter((file) => existsSync(join(root, file)))
  const source = files.filter((file) => /^(?:app|components|lib|landly-mobile\/src)\/.*\.[jt]sx?$/.test(file) || /^(?:next\.config\.js|proxy\.ts|landly-mobile\/app\.config\.js|\.env\.example)$/.test(file))
  for (const file of [...source, ...envFiles]) {
    const names = new Set(readFileSync(join(root, file), 'utf8').match(PUBLIC_SECRET) ?? [])
    for (const name of names) findings.push({ check: 'public-secret', detail: `${name} in ${file}` })
  }
  return findings
}

export function checkAvatarRules(rules: string): Finding[] {
  const block = /match \/avatars\/\{userId\} \{([\s\S]*?)\n {4}\}/.exec(rules)?.[1]
  if (!block) return [{ check: 'storage-avatars', detail: 'storage.rules has no /avatars/{userId} block' }]
  const findings: Finding[] = []
  if (!/allow list: if false;/.test(block)) findings.push({ check: 'storage-avatars', detail: 'avatars must have `allow list: if false;`' })
  if (/allow [^:;]*\bread\b/.test(block)) findings.push({ check: 'storage-avatars', detail: '`allow read` on avatars also grants list; use `allow get`' })
  if (!/contentType in \['image\/jpeg', 'image\/png', 'image\/webp'\]/.test(block)) findings.push({ check: 'storage-avatars', detail: 'avatar uploads must be limited to JPEG, PNG and WebP' })
  return findings
}

// Every place allowed to mint a Firebase custom token. Each one has checked a code or a passkey first.
const TOKEN_MINTERS = [
  'app/api/account/verify-email-otp/route.ts',
  'app/api/auth/passkey/login-verify/route.ts',
  'app/api/auth/verify-signup-otp/route.ts',
]
const SIGNUP_ROUTE = 'app/api/auth/verify-signup-otp/route.ts'

export function checkSignupTokenGuard(src: string): Finding[] {
  const findings: Finding[] = []
  const fail = (detail: string) => findings.push({ check: 'otp-token-minting', detail: `${SIGNUP_ROUTE}: ${detail}` })
  const calls = src.match(/createCustomToken\(/g)?.length ?? 0
  if (calls !== 1) fail(`expected one createCustomToken call, found ${calls}`)
  const guard = src.indexOf("if (outcome.kind !== 'claimed')")
  const mint = src.indexOf('createCustomToken(')
  if (guard < 0 || mint < guard) fail('createCustomToken must come after the matched-code guard')
  const already = /if \(alreadyVerified\) \{([\s\S]*?)\n {2}\}/.exec(src)?.[1]
  if (already === undefined || /token/i.test(already)) fail('the already-verified branch must return without a token')
  return findings
}

export function checkTokenMinting(root: string, files = repoFiles(root)): Finding[] {
  const findings: Finding[] = []
  for (const file of files) {
    if (!/^(?:app|lib|components)\/.*\.[jt]sx?$/.test(file) || TOKEN_MINTERS.includes(file)) continue
    if (/createCustomToken\(/.test(readFileSync(join(root, file), 'utf8'))) findings.push({ check: 'otp-token-minting', detail: `unreviewed createCustomToken call in ${file}` })
  }
  return [...findings, ...checkSignupTokenGuard(readFileSync(join(root, SIGNUP_ROUTE), 'utf8'))]
}

export function runSecurityChecks(root: string): Finding[] {
  const files = repoFiles(root)
  return [
    ...findHardcodedSecrets(root, files),
    ...findPublicSecrets(root, files),
    ...checkAvatarRules(readFileSync(join(root, 'storage.rules'), 'utf8')),
    ...checkTokenMinting(root, files),
  ]
}

if (/checkSecurity\.ts$/.test(process.argv[1] ?? '')) {
  const findings = runSecurityChecks(process.cwd())
  if (findings.length === 0) {
    console.log('Security checks passed: no hardcoded tokens, no public secrets, avatars not listable, token minting guarded.')
  } else {
    for (const finding of findings) console.error(`FAIL [${finding.check}] ${finding.detail}`)
    process.exit(1)
  }
}
