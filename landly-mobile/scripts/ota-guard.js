#!/usr/bin/env node
// node scripts/ota-guard.js <testflight|production>
// Run first by `npm run ota:testflight` / `ota:production` (package.json): exits 1, publishing nothing, when the runtimeVersion the update
// would carry is not the one of the newest finished native build of that profile (config/runtimeGuard.js), or while the shared offer parser
// is ahead of the API the update will read (config/apiContractGuard.js).
// OTA_RUNTIME_GUARD=off skips both checks; OTA_API_GUARD=off skips only the API one (an emergency only; say why in the commit or the update message).
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const { checkRuntimeGuard, resolveRuntimeVersion } = require('../config/runtimeGuard')
const { API_CONTRACT_FILES, DEPLOY_BRANCH, checkApiContract } = require('../config/apiContractGuard')

const profile = process.argv[2]
if (profile !== 'testflight' && profile !== 'production') {
  console.error('Usage: node scripts/ota-guard.js <testflight|production>')
  process.exit(2)
}
if (process.env.OTA_RUNTIME_GUARD === 'off') {
  console.warn('[ota-guard] skipped (OTA_RUNTIME_GUARD=off)')
  process.exit(0)
}

// The API contract first: it needs only git. The deploy branch is fetched (best effort) so the comparison is not against a stale ref.
if (process.env.OTA_API_GUARD === 'off') {
  console.warn('[ota-guard] API contract check skipped (OTA_API_GUARD=off)')
} else {
  const repo = path.join(__dirname, '..', '..')
  const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], cwd: repo }).trimEnd()
  const branch = DEPLOY_BRANCH[profile]
  try { git(['fetch', '--quiet', 'origin', branch]) } catch { /* offline: compare with the last fetched ref */ }
  const uncommitted = git(['status', '--porcelain', '--', ...API_CONTRACT_FILES]).split('\n').filter(Boolean).map((line) => line.slice(3))
  let ahead = null
  try { ahead = git(['log', '--format=%h', `origin/${branch}..HEAD`, '--', ...API_CONTRACT_FILES]).split('\n').filter(Boolean) } catch { ahead = null }
  const contract = checkApiContract({ profile, uncommitted, ahead })
  if (!contract.ok) {
    console.error(`[ota-guard] BLOCKED: the app would read offers from an API (origin/${contract.branch}) whose offer parser differs from this tree.`)
    for (const problem of contract.problems) console.error(`  - ${problem}`)
    console.error('Commit, merge and deploy the parser first, or set OTA_API_GUARD=off knowingly.')
    process.exit(1)
  }
  console.log(`[ota-guard] ok: the offer parser matches origin/${contract.branch}.`)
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
