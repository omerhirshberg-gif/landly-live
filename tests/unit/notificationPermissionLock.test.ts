import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The OS / browser notification prompt appears only from a tap, on the website
// onboarding's "Enable Notifications" button or the switch on /settings/notifications:
// never on launch, sign-in or when a step or page mounts. The native app has no push in v1, so it never asks at all:
// its wizard skips the notifications card and there is no expo-notifications.

const ROOT = path.resolve(__dirname, '../..')
const SOURCE_DIRS = ['app', 'components', 'lib', 'landly-mobile/src']
const SKIP = new Set(['node_modules', '.next', 'dist', 'ios', 'android'])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(full)
  }
  return out
}

const files = SOURCE_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)))
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/')
const read = (file: string) => readFileSync(file, 'utf8')
// Comments don't count: strip them before looking for calls.
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const PERMISSION_MODULES = ['components/auth/onboarding/notificationPermission.ts']
const WIZARDS = ['components/auth/onboarding/OnboardingWizard.tsx']
const PUSH_TOGGLE = 'components/settings/PushToggle.tsx'

describe('notification permission is asked only on tap', () => {
  it('requests the permission only inside the notificationPermission modules', () => {
    const offenders = files.filter((file) => /requestPermissionsAsync|Notification\.requestPermission\s*\(/.test(code(file))).map(rel)
    expect(offenders.sort()).toEqual([...PERMISSION_MODULES].sort())
  })

  it('imports that module only from the onboarding wizard and the settings switch', () => {
    const importers = files
      .filter((file) => !PERMISSION_MODULES.includes(rel(file)) && /notificationPermission['"]/.test(code(file)))
      .map(rel)
    expect(importers.sort()).toEqual([...WIZARDS, PUSH_TOGGLE].sort())
  })

  it.each(WIZARDS)('%s calls it once, inside the Enable handler, never in an effect', (wizard) => {
    const src = code(path.join(ROOT, wizard))
    expect(src.match(/requestNotificationPermission\(/g)).toHaveLength(1)
    const handler = src.match(/const handleEnable = async \(\) => \{[\s\S]*?\n  \}\n/)?.[0] ?? ''
    expect(handler).toContain('requestNotificationPermission()')
    // "Maybe later" asks nothing.
    const later = src.match(/const handleLater = async \(\) => \{[\s\S]*?\n  \}\n/)?.[0] ?? ''
    expect(later).not.toContain('requestNotificationPermission')
    for (const effect of src.match(/useEffect\([\s\S]*?\n  \}, \[[^\]]*\]\)/g) ?? []) {
      expect(effect).not.toContain('requestNotificationPermission')
    }
  })

  it('the settings switch asks only inside its tap handler, and saves only there', () => {
    const src = code(path.join(ROOT, PUSH_TOGGLE))
    expect(src.match(/requestNotificationPermission\(/g)).toHaveLength(1)
    expect(src.match(/updateUserNotificationsOptIn\(/g)).toHaveLength(1)
    const handler = src.match(/const toggle = async \(\) => \{[\s\S]*?\n  \}\n/)?.[0] ?? ''
    expect(handler).toContain('requestNotificationPermission()')
    expect(handler).toContain('updateUserNotificationsOptIn(')
    // Nothing is awaited before the prompt, or Safari and Firefox would drop the user gesture.
    expect(handler.slice(0, handler.indexOf('requestNotificationPermission()')).match(/await/g)).toHaveLength(1)
    expect(src).toContain('onClick={() => void toggle()}')
    expect(src.match(/toggle\(\)/g)).toHaveLength(1)
  })

  it('wires the website Enable and Maybe-later buttons to those handlers', () => {
    expect(read(path.join(ROOT, 'components/auth/onboarding/OnboardingWizard.tsx'))).toContain('onEnable={handleEnable} onLater={handleLater}')
  })

  it('the native app has no notification permission prompt in v1', () => {
    expect(files.filter((file) => rel(file).startsWith('landly-mobile/') && /expo-notifications|requestPermissionsAsync|notificationPermission/.test(code(file))).map(rel)).toEqual([])
    expect(read(path.join(ROOT, 'landly-mobile/package.json'))).not.toContain('expo-notifications')
    expect(read(path.join(ROOT, 'landly-mobile/app.json'))).not.toContain('expo-notifications')
  })
})
