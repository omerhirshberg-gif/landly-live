// Runtime-version guard for OTA publishing (npm run ota:testflight / ota:production). An EAS update only runs on binaries whose
// runtimeVersion equals the update's own, and the runtimeVersion here follows the app version ("appVersion" policy). Publishing from a
// tree whose native dependencies are newer than the installed binary (or whose version was bumped for a binary that is not out yet) puts
// JavaScript on a binary that cannot run it -- on 2026-11-29 that crashed TestFlight on launch. So an OTA is refused unless the runtime it
// would carry is the runtime of the NEWEST finished native build of the same profile, on every platform that has one.
// Pure CommonJS: scripts/ota-guard.js and the unit tests both load it.

/** The runtimeVersion an update built from this Expo config would carry, or null when it cannot be known without a build (fingerprint). */
function resolveRuntimeVersion(expo) {
  const rv = expo && expo.runtimeVersion
  if (typeof rv === 'string' && rv) return rv
  if (rv && rv.policy === 'appVersion' && typeof expo.version === 'string' && expo.version) return expo.version
  return null
}

/** The runtime a finished build shipped with: its own runtimeVersion, else its app version under the appVersion policy. */
function buildRuntime(build) {
  return build.runtimeVersion || build.appVersion || null
}

/**
 * @param {{ updateRuntime: string | null, profile: string, builds: Array<{ platform: string, status: string, buildProfile?: string, runtimeVersion?: string | null, appVersion?: string | null, appBuildVersion?: string | null, createdAt: string }> }} input
 * @returns {{ ok: boolean, problems: string[], targets: Array<{ platform: string, runtime: string | null, build: string | null | undefined }> }}
 */
function checkRuntimeGuard({ updateRuntime, profile, builds }) {
  const problems = []
  if (!updateRuntime) {
    return { ok: false, problems: ['The update\'s runtimeVersion cannot be resolved from app.json (set "runtimeVersion": { "policy": "appVersion" } or a string).'], targets: [] }
  }
  const finished = (builds || []).filter((b) => String(b.status).toUpperCase() === 'FINISHED' && (!b.buildProfile || b.buildProfile === profile))
  const newest = new Map()
  for (const b of finished) {
    const platform = String(b.platform).toUpperCase()
    const held = newest.get(platform)
    if (!held || Date.parse(b.createdAt) > Date.parse(held.createdAt)) newest.set(platform, b)
  }
  if (newest.size === 0) problems.push(`No finished "${profile}" build was found on EAS, so there is no binary this update could run on.`)
  const targets = []
  for (const [platform, b] of newest) {
    const runtime = buildRuntime(b)
    targets.push({ platform, runtime, build: b.appBuildVersion })
    if (runtime !== updateRuntime) {
      problems.push(`${platform}: the newest "${profile}" build (${b.appBuildVersion ?? '?'}) runs runtime ${runtime ?? 'unknown'}, this update would carry ${updateRuntime}.`)
    }
  }
  return { ok: problems.length === 0, problems, targets }
}

module.exports = { resolveRuntimeVersion, buildRuntime, checkRuntimeGuard }
