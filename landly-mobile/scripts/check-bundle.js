#!/usr/bin/env node
// npm run check:bundle -- exports the iOS JavaScript bundle (un-compiled, outside the repo) and boots it in scripts/bundle-smoke.js.
// Run by ota:testflight / ota:production before anything is published; run it by hand before an EAS build.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'landly-bundle-smoke-'))
try {
  execFileSync('npx', ['expo', 'export', '--platform', 'ios', '--no-bytecode', '--output-dir', out], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, CI: '1' } })
  const dir = path.join(out, '_expo', 'static', 'js', 'ios')
  const entry = fs.readdirSync(dir).find((f) => f.endsWith('.js'))
  if (!entry) throw new Error('the export produced no iOS bundle')
  execFileSync('node', [path.join(__dirname, 'bundle-smoke.js'), path.join(dir, entry)], { stdio: 'inherit' })
} catch (error) {
  console.error(`[check-bundle] FAILED: ${error.message.split('\n')[0]}`)
  process.exitCode = 1
} finally {
  fs.rmSync(out, { recursive: true, force: true })
}
