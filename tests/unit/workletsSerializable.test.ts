import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Regression: TestFlight 1.0.1 (11) closed with "[Worklets] Cannot copy value of type `KeyboardImpl`" (RCTFatalException) as soon as a sheet was touched,
// because SwipeSheet handed `Keyboard.dismiss` -- a method of the Keyboard object -- to scheduleOnRN. Worklets copies what it is given across runtimes and
// cannot copy such an object. scheduleOnRN must receive a plain function (or a React setter / callback), never `object.method`.
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))

describe('scheduleOnRN arguments', () => {
  it('never passes an object method (Keyboard.dismiss, Linking.openURL, ...) straight from a worklet', () => {
    const offenders = walk('landly-mobile/src').flatMap((f) =>
      readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (/scheduleOnRN\(\s*[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*\s*[,)]/.test(line) ? [`${f}:${i + 1}: ${line.trim()}`] : [])),
    )
    expect(offenders).toEqual([])
  })
  it('SwipeSheet dismisses the keyboard through a plain function', () => {
    const src = readFileSync('landly-mobile/src/components/SwipeSheet.tsx', 'utf8')
    expect(src).toContain('scheduleOnRN(dismissKeyboard)')
    expect(src).toMatch(/function dismissKeyboard\(\) \{\s*Keyboard\.dismiss\(\)\s*\}/)
  })
})
