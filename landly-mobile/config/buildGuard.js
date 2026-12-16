// Build-time environment guard for EAS profiles (docs/STORE_RELEASE.md). Pure CommonJS so app.config.js and the
// tests can both load it. A build that names its EAS profile (EAS_BUILD_PROFILE, set by EAS) must carry the Firebase
// project and API origin of that profile, or the config throws and the build stops: a "production" binary can never
// ship landly-dev values, and a DEV binary can never talk to PROD.
const PROD_PROJECT = 'landly-be752'
const DEV_PROJECT = 'landly-dev'
const PROD_API_ORIGIN = 'https://www.golandly.com'

/** Profile -> the Firebase project it must use. */
const PROFILE_PROJECT = {
  development: DEV_PROJECT,
  preview: DEV_PROJECT,
  testflight: DEV_PROJECT,
  production: PROD_PROJECT,
}

const LOCAL_HOST = /^(?:localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[?::1\]?)/i

function hostOf(url) {
  const authority = url.trim().replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0]
  return authority.slice(authority.lastIndexOf('@') + 1).split(':')[0].toLowerCase()
}

const PROD_HOST = /^(?:www\.)?golandly\.com$/

const GOOGLE_CLIENT_ID = /^(\d{6,})-[a-z0-9]{20,}\.apps\.googleusercontent\.com$/

// Google OAuth client IDs: well-formed, iOS and web distinct, and (when the Firebase sender ID is known) issued by the
// profile's own Google Cloud project, whose number is the Firebase messagingSenderId. A DEV client in a PROD build,
// or an ID that kept its quotes, would otherwise only surface as Google's "401 invalid_client" on a device.
function googleClientProblems(profile, ids, messagingSenderId) {
  const problems = []
  const entries = Object.entries(ids || {}).filter(([, id]) => id)
  for (const [platform, id] of entries) {
    const match = GOOGLE_CLIENT_ID.exec(id)
    if (!match) problems.push(`profile "${profile}": EXPO_PUBLIC_GOOGLE_${platform.toUpperCase()}_CLIENT_ID is not a Google OAuth client ID ("<project number>-<id>.apps.googleusercontent.com")`)
    else if (messagingSenderId && match[1] !== String(messagingSenderId).trim()) {
      problems.push(`profile "${profile}": EXPO_PUBLIC_GOOGLE_${platform.toUpperCase()}_CLIENT_ID belongs to Google Cloud project ${match[1]}, not the Firebase project ${messagingSenderId}`)
    }
  }
  if (ids?.ios && ids?.web && ids.ios === ids.web) problems.push(`profile "${profile}": the iOS and web Google client IDs must be different OAuth clients`)
  return problems
}

/**
 * Returns the list of problems for this profile (empty = fine). `profile` undefined means a local run (Expo Go,
 * `expo start`, `expo run:*`): nothing to enforce.
 */
function guardProblems({ profile, projectId, apiBaseUrl, googleClientIds, messagingSenderId }) {
  if (!profile) return []
  const expected = PROFILE_PROJECT[profile]
  if (!expected) return [`unknown EAS profile "${profile}" (expected one of ${Object.keys(PROFILE_PROJECT).join(', ')})`]
  const problems = []
  if (projectId !== expected) {
    problems.push(`profile "${profile}" must use Firebase project "${expected}", but EXPO_PUBLIC_FIREBASE_PROJECT_ID is "${projectId || '(unset)'}"`)
  }
  problems.push(...googleClientProblems(profile, googleClientIds, messagingSenderId))
  const api = (apiBaseUrl || '').trim()
  if (profile === 'production') {
    const normalized = api.replace(/^https?:\/\/golandly\.com(?=[:/?#]|$)/i, PROD_API_ORIGIN).replace(/\/+$/, '')
    if (normalized !== PROD_API_ORIGIN) problems.push(`profile "production" must use EXPO_PUBLIC_API_BASE_URL=${PROD_API_ORIGIN} (got "${api || '(unset)'}")`)
  } else if (profile === 'development') {
    // development: unset, a LAN / localhost address or a DEV URL are all fine, but never the PROD web app.
    if (api && PROD_HOST.test(hostOf(api))) problems.push(`profile "development" must not point at the PROD web app (got "${api}"); use a LAN / localhost address or the DEV web app`)
  } else {
    // preview / testflight: an explicit DEV origin, never local, never PROD, never an unset value that would fall back to PROD.
    if (!api) problems.push(`profile "${profile}" needs an explicit EXPO_PUBLIC_API_BASE_URL for the DEV web app (unset falls back to PROD)`)
    else if (!/^https:\/\//i.test(api)) problems.push(`profile "${profile}" needs an https EXPO_PUBLIC_API_BASE_URL (got "${api}")`)
    else if (LOCAL_HOST.test(hostOf(api))) problems.push(`profile "${profile}" must not use a local EXPO_PUBLIC_API_BASE_URL (got "${api}")`)
    else if (PROD_HOST.test(hostOf(api))) problems.push(`profile "${profile}" must not point at the PROD web app (got "${api}")`)
  }
  return problems
}

// EAS Update (OTA): `eas update` never sets EAS_BUILD_PROFILE, so the npm scripts name the profile in
// LANDLY_UPDATE_PROFILE. Only store-facing profiles receive updates, and each maps to one branch and one EAS
// environment (kept in package.json scripts, asserted by tests/mobile/buildGuard.test.ts).
const UPDATE_PROFILES = {
  testflight: { branch: 'testflight', environment: 'preview' },
  production: { branch: 'production', environment: 'production' },
}

/** True when this Node process is the EAS CLI running `eas update` (argv: .../eas-cli/... update ...). */
function isEasUpdateCommand(argv = process.argv) {
  const args = argv.slice(1).map(String)
  return args.some((a) => /(^|[\\/])eas(-cli)?([\\/]|\.js$|$)/.test(a)) && args.includes('update')
}

/**
 * The profile this config evaluation is for: the EAS build profile, else the explicit update profile. Problems:
 * an update without a profile (fails closed), an unknown or non-updatable profile, or a build profile that
 * disagrees with the update profile.
 */
function resolveProfile({ buildProfile, updateProfile, argv = process.argv } = {}) {
  const problems = []
  if (updateProfile && !UPDATE_PROFILES[updateProfile]) {
    problems.push(`LANDLY_UPDATE_PROFILE "${updateProfile}" is not updatable (expected one of ${Object.keys(UPDATE_PROFILES).join(', ')})`)
  }
  if (buildProfile && updateProfile && buildProfile !== updateProfile) {
    problems.push(`EAS_BUILD_PROFILE "${buildProfile}" conflicts with LANDLY_UPDATE_PROFILE "${updateProfile}"`)
  }
  if (!buildProfile && !updateProfile && isEasUpdateCommand(argv)) {
    problems.push('`eas update` needs an explicit profile: run `npm run update:testflight` or `npm run update:production` (sets LANDLY_UPDATE_PROFILE)')
  }
  return { profile: buildProfile || updateProfile || undefined, problems }
}

function assertBuildEnvironment(input) {
  const problems = guardProblems(input)
  if (problems.length) {
    throw new Error(`EAS build environment guard failed:\n - ${problems.join('\n - ')}\nFix the "${input.profile}" environment variables in EAS (docs/STORE_RELEASE.md).`)
  }
}

/**
 * Android push: the app's FCM token is minted by the project in google-services.json, and the server sends with its own
 * project's service account, so a file from the other environment would build fine and never receive anything. Checked
 * on the EAS builder for Android, where the file variable GOOGLE_SERVICES_JSON is a path on disk (it is not available
 * to the config evaluation on a developer's machine, or to iOS builds and updates, which don't use it).
 */
function googleServicesProblems({ profile, platform, onBuilder, path, packageName, readFile }) {
  if (!profile || !onBuilder || platform !== 'android') return []
  const expected = PROFILE_PROJECT[profile]
  if (!expected) return []
  if (!path) return [`profile "${profile}" needs the GOOGLE_SERVICES_JSON file variable (google-services.json of "${expected}") for Android push`]
  let json
  try {
    json = JSON.parse(readFile(path))
  } catch {
    return [`profile "${profile}": GOOGLE_SERVICES_JSON is not a readable google-services.json`]
  }
  const problems = []
  const projectId = json?.project_info?.project_id
  if (projectId !== expected) problems.push(`profile "${profile}" must use the google-services.json of "${expected}", but GOOGLE_SERVICES_JSON is from "${projectId || '(unknown)'}"`)
  const packages = (Array.isArray(json?.client) ? json.client : []).map((c) => c?.client_info?.android_client_info?.package_name)
  if (packageName && !packages.includes(packageName)) problems.push(`profile "${profile}": GOOGLE_SERVICES_JSON has no Android app registered for ${packageName}`)
  return problems
}

function assertGoogleServices(input) {
  const problems = googleServicesProblems(input)
  if (problems.length) {
    throw new Error(`EAS build environment guard failed:\n - ${problems.join('\n - ')}\nSee docs/push-notifications.md.`)
  }
}

module.exports = { googleServicesProblems, assertGoogleServices, PROD_PROJECT, DEV_PROJECT, PROD_API_ORIGIN, PROFILE_PROJECT, UPDATE_PROFILES, guardProblems, assertBuildEnvironment, isEasUpdateCommand, resolveProfile }
