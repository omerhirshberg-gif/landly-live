import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createFatalStore, describeError, installGlobalErrorHandler, type GlobalErrorUtils } from '../../landly-mobile/src/lib/fatalError'

const fakeErrorUtils = () => {
  let handler: (e: unknown, fatal?: boolean) => void = vi.fn()
  const original = handler
  const utils: GlobalErrorUtils = { getGlobalHandler: () => handler, setGlobalHandler: (h) => { handler = h } }
  return { utils, original, fire: (e: unknown, fatal?: boolean) => handler(e, fatal), current: () => handler }
}

describe('global fatal error handler (keeps expo-updates ErrorRecovery from aborting the app)', () => {
  it('records a fatal error and does NOT hand it to the previous (native fatal) handler', () => {
    const { utils, original, fire } = fakeErrorUtils()
    const store = createFatalStore()
    installGlobalErrorHandler(utils, store, () => undefined)
    fire(new TypeError('undefined is not a function'), true)
    expect(store.get()?.name).toBe('TypeError')
    expect(store.get()?.message).toBe('undefined is not a function')
    expect(original).not.toHaveBeenCalled()
  })
  it('passes non-fatal errors on to the previous handler and records nothing', () => {
    const { utils, original, fire } = fakeErrorUtils()
    const store = createFatalStore()
    installGlobalErrorHandler(utils, store, () => undefined)
    const e = new Error('soft')
    fire(e, false)
    expect(original).toHaveBeenCalledWith(e, false)
    expect(store.get()).toBeNull()
  })
  it('keeps the FIRST fatal error (later ones are fallout) and notifies subscribers once; clear resets it', () => {
    const store = createFatalStore()
    const seen = vi.fn()
    store.subscribe(seen)
    store.report(new Error('first'), 1)
    store.report(new Error('second'), 2)
    expect(store.get()?.message).toBe('first')
    expect(seen).toHaveBeenCalledTimes(1)
    store.clear()
    expect(store.get()).toBeNull()
    expect(seen).toHaveBeenCalledTimes(2)
  })
  it('never throws out of the handler, even when recording or logging throws', () => {
    const { utils, fire } = fakeErrorUtils()
    installGlobalErrorHandler(utils, { report: () => { throw new Error('store down') } }, () => { throw new Error('log down') })
    expect(() => fire(new Error('boom'), true)).not.toThrow()
  })
  it('puts the previous handler back, and tolerates a missing ErrorUtils', () => {
    const { utils, original, current } = fakeErrorUtils()
    const restore = installGlobalErrorHandler(utils, createFatalStore(), () => undefined)
    expect(current()).not.toBe(original)
    restore()
    expect(current()).toBe(original)
    expect(() => installGlobalErrorHandler(undefined)()).not.toThrow()
  })
  it('describes any thrown value: errors, strings, objects, null, with a bounded stack and message', () => {
    expect(describeError('plain text').message).toBe('plain text')
    expect(describeError({ code: 7 }).message).toBe('{"code":7}')
    expect(describeError(null).message).toBe('null')
    const long = Object.assign(new Error('x'.repeat(2000)), { stack: Array.from({ length: 40 }, (_, i) => `at f${i}`).join('\n') })
    const d = describeError(long)
    expect(d.message).toHaveLength(400)
    expect(d.stack.split('\n')).toHaveLength(8)
  })
  it('the root layout installs the handler before anything renders and wraps the app in the gate', () => {
    const layout = readFileSync('landly-mobile/src/app/_layout.tsx', 'utf8')
    expect(layout).toContain('installGlobalErrorHandler((globalThis as { ErrorUtils?: GlobalErrorUtils }).ErrorUtils)')
    expect(layout.indexOf('installGlobalErrorHandler(')).toBeLessThan(layout.indexOf('export default function RootLayout'))
    expect(layout).toMatch(/<LangProvider>\s*<FatalErrorGate>[\s\S]*<\/FatalErrorGate>\s*<\/LangProvider>/)
  })
  it('production builds never show the technical detail', () => {
    const gate = readFileSync('landly-mobile/src/components/FatalErrorGate.tsx', 'utf8')
    expect(gate).toContain("projectId !== 'landly-be752'")
    expect(gate).toContain('{showDetail() && (')
  })
})
