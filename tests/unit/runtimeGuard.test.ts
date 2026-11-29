import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { checkRuntimeGuard, resolveRuntimeVersion, buildRuntime } = require('../../landly-mobile/config/runtimeGuard.js') as {
  checkRuntimeGuard: (i: unknown) => { ok: boolean; problems: string[]; targets: { platform: string; runtime: string | null; build: string | null }[] }
  resolveRuntimeVersion: (e: unknown) => string | null
  buildRuntime: (b: unknown) => string | null
}

const build = (platform: string, appVersion: string, createdAt: string, extra: Record<string, unknown> = {}) => ({ platform, status: 'FINISHED', buildProfile: 'testflight', appVersion, runtimeVersion: null, appBuildVersion: '1', createdAt, ...extra })

describe('OTA runtime guard', () => {
  it('resolves the runtime from app.json: appVersion policy follows the version, a string is kept, fingerprint is unknowable', () => {
    expect(resolveRuntimeVersion({ version: '1.0.1', runtimeVersion: { policy: 'appVersion' } })).toBe('1.0.1')
    expect(resolveRuntimeVersion({ version: '1.0.1', runtimeVersion: '2.0.0' })).toBe('2.0.0')
    expect(resolveRuntimeVersion({ version: '1.0.1', runtimeVersion: { policy: 'fingerprint' } })).toBeNull()
    expect(resolveRuntimeVersion({})).toBeNull()
  })
  it('a build runs its own runtimeVersion, else its app version', () => {
    expect(buildRuntime({ runtimeVersion: '3', appVersion: '1.0.1' })).toBe('3')
    expect(buildRuntime({ runtimeVersion: null, appVersion: '1.0.1' })).toBe('1.0.1')
  })
  it('passes when the update runtime is the newest finished build of the profile on every platform', () => {
    const r = checkRuntimeGuard({ updateRuntime: '1.0.1', profile: 'testflight', builds: [build('IOS', '1.0.1', '2026-11-29T16:36:00Z'), build('ANDROID', '1.0.1', '2026-11-29T16:45:00Z'), build('IOS', '1.0.0', '2026-11-24T15:51:00Z')] })
    expect(r.ok).toBe(true)
    expect(r.targets.map((t) => t.platform).sort()).toEqual(['ANDROID', 'IOS'])
  })
  it('blocks the 2026-11-29 case: JavaScript for 1.0.0 published when the newest binary is 1.0.1, and the reverse', () => {
    const builds = [build('IOS', '1.0.1', '2026-11-29T16:36:00Z'), build('IOS', '1.0.0', '2026-11-24T15:51:00Z')]
    expect(checkRuntimeGuard({ updateRuntime: '1.0.0', profile: 'testflight', builds }).ok).toBe(false)
    expect(checkRuntimeGuard({ updateRuntime: '1.0.2', profile: 'testflight', builds }).problems[0]).toMatch(/IOS.*1\.0\.1.*1\.0\.2/)
  })
  it('blocks when any platform lags (iOS out on 1.0.1, Android still on 1.0.0)', () => {
    const r = checkRuntimeGuard({ updateRuntime: '1.0.1', profile: 'testflight', builds: [build('IOS', '1.0.1', '2026-11-29T16:36:00Z'), build('ANDROID', '1.0.0', '2026-11-24T16:40:00Z')] })
    expect(r.ok).toBe(false)
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toContain('ANDROID')
  })
  it('ignores unfinished builds and other profiles, and blocks with no build at all or no resolvable runtime', () => {
    const noise = [build('IOS', '9.9.9', '2026-11-30T00:00:00Z', { status: 'ERRORED' }), build('IOS', '9.9.9', '2026-11-30T00:00:00Z', { buildProfile: 'production' })]
    expect(checkRuntimeGuard({ updateRuntime: '1.0.1', profile: 'testflight', builds: [...noise, build('IOS', '1.0.1', '2026-11-29T16:36:00Z')] }).ok).toBe(true)
    expect(checkRuntimeGuard({ updateRuntime: '1.0.1', profile: 'testflight', builds: noise }).ok).toBe(false)
    expect(checkRuntimeGuard({ updateRuntime: null, profile: 'testflight', builds: [] }).ok).toBe(false)
  })
  it('both OTA scripts run the guard before publishing', () => {
    const scripts = (JSON.parse(readFileSync('landly-mobile/package.json', 'utf8')) as { scripts: Record<string, string> }).scripts
    expect(scripts['ota:testflight']).toMatch(/^node scripts\/ota-guard\.js testflight && /)
    expect(scripts['ota:production']).toMatch(/^node scripts\/ota-guard\.js production && /)
  })
})
