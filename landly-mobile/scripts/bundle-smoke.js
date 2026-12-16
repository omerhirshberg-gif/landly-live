#!/usr/bin/env node
// node scripts/bundle-smoke.js <bundle.js>      (npm run check:bundle exports the iOS bundle first)
// Boots an exported, un-minified-bytecode JavaScript bundle in a Node VM against a permissive stand-in for React Native's native side
// (every native module and global is a stub that accepts any call), and reports the first error thrown while the module graph loads and
// the entry runs. It catches what ended TestFlight build 1.0.1 (11) on launch -- a top-level throw during startup -- before an EAS build or OTA,
// without a simulator. It does not render screens and cannot see native-module behaviour.
const fs = require('node:fs')
const vm = require('node:vm')

const bundlePath = process.argv[2]
if (!bundlePath || !fs.existsSync(bundlePath)) {
  console.error('Usage: node scripts/bundle-smoke.js <path to the exported .js bundle>')
  process.exit(2)
}

// Any property read, call or construction yields another stub, so a native module that is "missing" in Node never throws by itself.
function stub(label) {
  const target = function () {}
  return new Proxy(target, {
    get(_, key) {
      if (key === 'replace' && /url/i.test(label)) return (a, b) => 'http://smoke.invalid/index.bundle'
      if (key === Symbol.toPrimitive) return (hint) => (hint === 'number' ? 0 : /url/i.test(label) ? 'http://smoke.invalid/index.bundle' : /manifest|json|config|constants|settings/i.test(label) ? '{}' : 'http://smoke.invalid/')
      if (key === 'then') return undefined
      // expo-notifications reads this AsyncFunction at import time and chains .then on it; on a device it is a Promise.
      if (key === 'getRegistrationInfoAsync') return () => Promise.resolve(null)
      if (key === Symbol.iterator) return function* () {}
      if (key === 'toString') return () => `[stub ${label}]`
      if (key === 'prototype') return target.prototype
      return stub(`${label}.${String(key)}`)
    },
    apply: () => stub(`${label}()`),
    construct: () => stub(`new ${label}`),
    has: () => true,
  })
}

const startTimers = []
const callable = []
const sandbox = {
  __DEV__: false,
  // Leaves ErrorUtils' default handler (it rethrows). With React Native's own handler a module that throws while loading is reported to a
  // stubbed native ExceptionsManager and swallowed, which is exactly how a startup crash hides from a check like this one.
  __fbDisableExceptionsManager: true,
  console: { log() {}, info() {}, debug() {}, warn() {}, error: (...a) => startTimers.push(['console.error', a.map(String).join(' ').slice(0, 300)]), trace() {}, assert() {}, table() {}, group() {}, groupEnd() {}, groupCollapsed() {} },
  setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, setImmediate: () => 0, clearImmediate() {},
  requestAnimationFrame: () => 0, cancelAnimationFrame() {}, queueMicrotask: (f) => Promise.resolve().then(f),
  performance: { now: () => Date.now(), mark() {}, measure() {} },
  process: { env: { NODE_ENV: 'production' }, platform: 'ios' },
  __workletsModuleProxy: stub('worklets'), __nativeComponentRegistry__hasComponent: () => true,
  expo: stub('expo'), ExpoModules: stub('ExpoModules'),
  nativeModuleProxy: stub('nativeModuleProxy'), __turboModuleProxy: () => stub('turbo'), nativeFabricUIManager: stub('fabric'),
  nativePerformanceNow: () => Date.now(), nativeLoggingHook() {}, nativeRequire() {}, __fbBatchedBridgeConfig: { remoteModuleConfig: [] },
  __fbBatchedBridge: stub('bridge'), RN$Bridgeless: true, RN$registerCallableModule: (name) => callable.push(name), HermesInternal: undefined,
  // A native stand-in value (a stubbed launch URL) is not a valid URL in Node; the real one is. Tolerate that here only.
  URL: class SmokeURL { constructor(value, base) { try { return new URL(String(value), base) } catch { return new URL('http://smoke.invalid/') } } },
  URLSearchParams, TextEncoder, TextDecoder, AbortController, Event, EventTarget, Blob: undefined, structuredClone,
  navigator: { product: 'ReactNative', userAgent: 'smoke', onLine: true }, location: { href: 'http://smoke.invalid/', origin: 'http://smoke.invalid', protocol: 'http:', host: 'smoke.invalid', pathname: '/' }, document: undefined,
}
sandbox.global = sandbox
sandbox.globalThis = sandbox
sandbox.window = sandbox
sandbox.self = sandbox
vm.createContext(sandbox)

const code = fs.readFileSync(bundlePath, 'utf8')
const started = Date.now()
try {
  new vm.Script(code, { filename: 'bundle.js' }).runInContext(sandbox, { timeout: 60000 })
} catch (error) {
  const stack = String(error && error.stack ? error.stack : error).split('\n').slice(0, 10).join('\n')
  console.error(`[bundle-smoke] FAILED while loading the bundle: ${error && error.message}\n${stack}`)
  process.exit(1)
}
// A bundle that evaluates but never initialises React Native (the entry did not run, or stopped silently) proves nothing.
if (!callable.includes('AppRegistry')) {
  console.error('[bundle-smoke] FAILED: the bundle evaluated but React Native never registered AppRegistry, so the entry did not run to completion.')
  for (const [k, v] of startTimers.slice(0, 5)) console.error(`  ${k}: ${v}`)
  process.exit(1)
}
// expo-router loads the app's screens lazily, so evaluating the entry alone never runs them. Require every module the bundle defines, so a
// top-level throw anywhere in the graph (a missing export used at load, a bad require, a native module read at import time) fails here.
const ids = [...new Set([...code.matchAll(/\},(\d+),\[[\d,]*\](?:,"[^"]*")?\)/g)].map((m) => Number(m[1])))]
// Errors that only exist because the sandbox has no app configuration (expo-constants is a stub, so Firebase gets no API key). Each one is
// something the app does correctly on a device (Reanimated likewise checks for its native half, which Node has none of); anything not
// listed here is a real failure.
const EXPECTED_IN_NODE = [/auth\/invalid-api-key/, /Native part of Reanimated doesn't seem to be initialized/]
const failures = new Map()
for (const id of ids) {
  try {
    vm.runInContext(`__r(${id})`, sandbox, { timeout: 20000 })
  } catch (error) {
    const message = String(error && error.message ? error.message : error).slice(0, 220)
    if (EXPECTED_IN_NODE.some((re) => re.test(message))) continue
    if (!failures.has(message)) failures.set(message, { id, stack: String(error && error.stack).split('\n').slice(0, 4).join('\n') })
  }
}
if (ids.length < 500) {
  console.error(`[bundle-smoke] FAILED: only ${ids.length} module ids were found in the bundle; the check cannot be trusted (bundle format changed?).`)
  process.exit(1)
}
if (failures.size > 0) {
  console.error(`[bundle-smoke] FAILED: ${failures.size} distinct error(s) while loading ${ids.length} modules:`)
  for (const [message, { id, stack }] of [...failures].slice(0, 8)) console.error(`  module ${id}: ${message}\n${stack}`)
  process.exit(1)
}
console.log(`[bundle-smoke] ok: all ${ids.length} modules loaded without throwing (${Date.now() - started} ms, ${(code.length / 1e6).toFixed(1)} MB bundle).`)
