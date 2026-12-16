import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkAvatarRules, checkSignupTokenGuard, findHardcodedSecrets, findPublicSecrets, runSecurityChecks } from '@/scripts/checkSecurity'

describe('the security gate', () => {
  it('passes on this working tree', () => {
    expect(runSecurityChecks(process.cwd())).toEqual([])
  }, 60_000)

  const dirs: string[] = []
  const fixture = (name: string, contents: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'landly-gate-'))
    dirs.push(dir)
    writeFileSync(join(dir, name), contents)
    return dir
  }
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

  it('catches a hardcoded Meta token and does not repeat it', () => {
    const token = `EAA${'b7'.repeat(100)}`
    const dir = fixture('leak.mjs', `const token = '${token}'\n`)
    const findings = findHardcodedSecrets(dir, ['leak.mjs'])
    expect(findings).toEqual([{ check: 'hardcoded-secret', detail: 'Meta access token in leak.mjs:1' }])
    expect(JSON.stringify(findings)).not.toContain(token)
  })

  it('catches a server secret behind a public prefix', () => {
    const dir = fixture('next.config.js', `process.env.${['NEXT', 'PUBLIC', 'TRANZILA', 'SECRET'].join('_')}\n`)
    expect(findPublicSecrets(dir, ['next.config.js'])).toHaveLength(1)
  })

  it('catches listable or SVG-accepting avatar rules', () => {
    const old = `    match /avatars/{userId} {\n      allow read: if true;\n      allow create: if request.resource.contentType.matches('image/.*');\n    }\n`
    expect(checkAvatarRules(old).map((f) => f.detail)).toHaveLength(3)
  })

  it('catches a token minted for an already-verified account', () => {
    const bad = `  if (alreadyVerified) {\n    return reply({ ok: true, customToken: await adminAuth.createCustomToken(uid) })\n  }\n  if (outcome.kind !== 'claimed') return\n`
    expect(checkSignupTokenGuard(bad).length).toBeGreaterThan(0)
  })
})

describe('framing headers (next.config.js)', () => {
  afterEach(() => vi.unstubAllEnvs())
  const headersWith = async (env: Record<string, string>) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
    const load = createRequire(import.meta.url)
    const path = load.resolve('../../next.config.js')
    delete load.cache[path]
    return (await load(path).headers()) as { source: string; headers: { key: string; value: string }[] }[]
  }

  it('denies framing everywhere but the card frame and Firebase’s auth helpers', async () => {
    const rule = (await headersWith({})).find((r) => r.headers.some((h) => h.key === 'X-Frame-Options'))!
    expect(rule.headers).toEqual([
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
    ])
    expect(rule.source).toBe('/((?!__/auth/|__/firebase/|checkout/card-frame$).*)')
  })

  it('lets only our origin and the configured app origins frame the card page on Vercel', async () => {
    const rule = (await headersWith({ VERCEL: '1', CORS_ALLOWED_ORIGINS: 'https://app.golandly.com/, junk' })).find((r) => r.source === '/checkout/card-frame')!
    expect(rule.headers).toEqual([{ key: 'Content-Security-Policy', value: "frame-ancestors 'self' https://app.golandly.com" }])
  })
})
