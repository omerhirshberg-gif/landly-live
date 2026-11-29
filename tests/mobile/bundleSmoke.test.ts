import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The exported iOS bundle must load: every module in it is required in a Node VM against stubbed native modules (landly-mobile/scripts/bundle-smoke.js),
// so a top-level throw -- the class of failure that closed TestFlight build 1.0.1 (11) on launch -- fails here, before an EAS build or an OTA.
// The export takes about a minute, so the full run is opt-in: BUNDLE_SMOKE=1 npx vitest run tests/mobile/bundleSmoke.test.ts (or npm run check:bundle in landly-mobile/).
describe('bundle smoke test', () => {
  const scripts = (JSON.parse(readFileSync('landly-mobile/package.json', 'utf8')) as { scripts: Record<string, string> }).scripts

  it('is wired into check:bundle and into both OTA scripts, after the runtime guard and before publishing', () => {
    expect(scripts['check:bundle']).toBe('node scripts/check-bundle.js')
    for (const name of ['ota:testflight', 'ota:production']) {
      const s = scripts[name]
      expect(s.indexOf('ota-guard.js')).toBeGreaterThanOrEqual(0)
      expect(s.indexOf('check-bundle.js')).toBeGreaterThan(s.indexOf('ota-guard.js'))
      expect(s.indexOf('check-bundle.js')).toBeLessThan(s.indexOf('update:'))
    }
  })
  it('only allowlists the two errors that exist because Node has no app config or native Reanimated', () => {
    const src = readFileSync('landly-mobile/scripts/bundle-smoke.js', 'utf8')
    expect(src).toMatch(/EXPECTED_IN_NODE = \[\/auth\\\/invalid-api-key\/, \/Native part of Reanimated/)
    expect(src).toContain('__fbDisableExceptionsManager: true')
  })
  it.skipIf(!process.env.BUNDLE_SMOKE)('the real exported bundle loads: every module evaluates without throwing', () => {
    const out = execFileSync('node', ['landly-mobile/scripts/check-bundle.js'], { encoding: 'utf8', timeout: 280000 })
    expect(out).toMatch(/\[bundle-smoke\] ok: all \d{4} modules loaded/)
  }, 290000)
})
