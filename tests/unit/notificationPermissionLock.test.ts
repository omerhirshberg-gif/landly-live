import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The OS / browser notification prompt appears only from a tap: the onboarding's "Enable Notifications" button or the
// push switch in Settings > Notifications, on the website and in the app. Never on launch, sign-in, a token refresh or
// when a step or page mounts.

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

const PERMISSION_MODULES = ['components/auth/onboarding/notificationPermission.ts', 'landly-mobile/src/lib/push/notificationPermission.ts']
const WIZARDS = ['components/auth/onboarding/OnboardingWizard.tsx', 'landly-mobile/src/auth/onboarding/OnboardingWizard.tsx']
const WEB_TOGGLE = 'components/settings/PushToggle.tsx'
const NATIVE_TOGGLE = 'landly-mobile/src/components/PushToggle.tsx'
const NATIVE_DEVICE = 'landly-mobile/src/lib/push/pushDevice.ts'

const src = (file: string) => code(path.join(ROOT, file))
const effects = (text: string) => text.match(/useEffect\([\s\S]*?\n  \}, \[[^\]]*\]\)/g) ?? []
const handler = (text: string, name: string) => text.match(new RegExp(`const ${name} = async \\(\\) => \\{[\\s\\S]*?\\n  \\}\\n`))?.[0] ?? ''

describe('notification permission is asked only on tap', () => {
  it('touches the system prompt only inside the two notificationPermission modules', () => {
    const offenders = files.filter((file) => /requestPermissionsAsync|Notification\.requestPermission\s*\(/.test(code(file))).map(rel)
    expect(offenders.sort()).toEqual([...PERMISSION_MODULES].sort())
  })

  it('only the wizards and the switches can reach a function that prompts', () => {
    const callers = files
      .filter((file) => !PERMISSION_MODULES.includes(rel(file)) && /\b(?:requestNotificationPermission|enablePush\(|enableWebPush\()/.test(code(file)))
      .map(rel)
      .filter((file) => file !== 'lib/push/webPush.ts')
    expect(callers.sort()).toEqual([...WIZARDS, WEB_TOGGLE, NATIVE_TOGGLE, NATIVE_DEVICE].sort())
  })

  it.each(WIZARDS)('%s prompts only from the Enable handler, never in an effect or from Maybe later', (wizard) => {
    const text = src(wizard)
    expect(text.match(/enable(?:Web)?Push\(/g)).toHaveLength(1)
    expect(handler(text, 'handleEnable')).toMatch(/enable(?:Web)?Push\(/)
    for (const effect of effects(text)) expect(effect).not.toMatch(/enable(?:Web)?Push|requestNotificationPermission/)
    expect(text.match(/const handleLater[\s\S]*?\n  \}\n/)?.[0]).not.toMatch(/enable(?:Web)?Push|requestNotificationPermission/)
  })

  it.each([WEB_TOGGLE, NATIVE_TOGGLE])('%s prompts only inside its tap handler', (toggle) => {
    const text = src(toggle)
    expect(text.match(/enable(?:Web)?Push\(/g)).toHaveLength(1)
    expect(handler(text, 'toggle')).toMatch(/enable(?:Web)?Push\(/)
    for (const effect of effects(text)) expect(effect).not.toMatch(/enable(?:Web)?Push|requestNotificationPermission/)
    expect(text.match(/toggle\(\)/g)).toHaveLength(1)
  })

  it('on the web nothing is awaited before the prompt, or Safari and Firefox would drop the user gesture', () => {
    const fn = src('lib/push/webPush.ts').match(/export async function enableWebPush[\s\S]*?\n\}\n/)?.[0] ?? ''
    expect(fn.match(/await/)?.index).toBe(fn.indexOf('await ask()'))
    const toggle = handler(src(WEB_TOGGLE), 'toggle')
    const before = toggle.slice(0, toggle.indexOf('enableWebPush('))
    // The only await ahead of it is on the other branch (turning the switch off).
    expect(before.match(/await/g)).toEqual(['await', 'await'])
    expect(before).toContain('if (on) {')
  })

  it('a token refresh never prompts', () => {
    for (const [file, name] of [['lib/push/webPush.ts', 'refreshWebPush'], [NATIVE_DEVICE, 'refreshPush']] as const) {
      const fn = src(file).match(new RegExp(`export async function ${name}[\\s\\S]*?\\n\\}\\n`))?.[0] ?? ''
      expect(fn).not.toBe('')
      expect(fn).not.toMatch(/requestNotificationPermission|\bask\(/)
    }
  })

  it('wires the Enable and Maybe-later buttons to those handlers', () => {
    expect(read(path.join(ROOT, WIZARDS[0]!))).toContain('onEnable={handleEnable} onLater={handleLater}')
    expect(read(path.join(ROOT, WIZARDS[1]!))).toContain('onEnable={() => void handleEnable()} onLater={handleLater}')
  })
})
