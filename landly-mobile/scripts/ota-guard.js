#!/usr/bin/env node
// node scripts/ota-guard.js <testflight|production>
// Run first by `npm run ota:testflight` / `ota:production` (package.json): exits 1, publishing nothing, when the runtimeVersion the update
// would carry is not the one of the newest finished native build of that profile (config/runtimeGuard.js).
// OTA_RUNTIME_GUARD=off skips it (an emergency only; say why in the commit or the update message).
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const { checkRuntimeGuard, resolveRuntimeVersion } = require('../config/runtimeGuard')

const profile = process.argv[2]
if (profile !== 'testflight' && profile !== 'production') {
  console.error('Usage: node scripts/ota-guard.js <testflight|production>')
  process.exit(2)
}
if (process.env.OTA_RUNTIME_GUARD === 'off') {
  console.warn('[ota-guard] skipped (OTA_RUNTIME_GUARD=off)')
  process.exit(0)
}

const expo = require(path.join(__dirname, '..', 'app.json')).expo
const updateRuntime = resolveRuntimeVersion(expo)

let builds
try {
  const out = execFileSync('npx', ['--yes', 'eas-cli@latest', 'build:list', '--platform', 'all', '--build-profile', profile, '--status', 'finished', '--limit', '10', '--json', '--non-interactive'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], cwd: path.join(__dirname, '..') })
  builds = JSON.parse(out)
} catch (error) {
  console.error(`[ota-guard] could not read the "${profile}" builds from EAS (${error.message.split('\n')[0]}). Publishing is blocked: sign in with \`npx eas-cli login\`, or set OTA_RUNTIME_GUARD=off knowingly.`)
  process.exit(1)
}

const result = checkRuntimeGuard({ updateRuntime, profile, builds })
if (!result.ok) {
  console.error(`[ota-guard] BLOCKED: this update would carry runtime ${updateRuntime ?? '?'}.`)
  for (const problem of result.problems) console.error(`  - ${problem}`)
  console.error('Publish an OTA only after the native build with that runtime is installed, or build a new binary first.')
  process.exit(1)
}
console.log(`[ota-guard] ok: runtime ${updateRuntime} matches ${result.targets.map((t) => `${t.platform} build ${t.build}`).join(', ')}.`)
