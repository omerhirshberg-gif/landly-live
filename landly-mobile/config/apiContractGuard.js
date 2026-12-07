// API-contract guard for OTA publishing (npm run ota:testflight / ota:production). The app reads its offers from the deployed web app
// (https://dev.golandly.com for testflight, https://www.golandly.com for production), and that server parses every offer with
// lib/offers/{offerDocument,branches,kosher}.ts before it sends it: a field the deployed parser does not know never reaches the app. An OTA
// bundled from a tree whose parser is ahead of the deployment ships screens that read fields the API does not send yet (on 2026-12-07 the
// "Kosher Mehadrin" filter answered 0 results on TestFlight: mehadrinBranchCount was parsed only by the local, uncommitted code). So an OTA is
// refused while those files have uncommitted changes, or commits that the branch deploying the profile's API does not have yet.
// Pure CommonJS: scripts/ota-guard.js and the unit tests both load it.

/** The shared files that decide what the public offers API sends (app/api/public/offers/route.ts). */
const API_CONTRACT_FILES = ['lib/offers/offerDocument.ts', 'lib/offers/branches.ts', 'lib/offers/kosher.ts']

/** The branch whose Vercel deployment serves each profile's API: Preview (dev.golandly.com) and Production (www.golandly.com). */
const DEPLOY_BRANCH = { testflight: 'development', production: 'main' }

/**
 * `uncommitted`: the contract files `git status --porcelain` lists. `ahead`: the commits on HEAD, not on origin/<deploy branch>, that touch
 * them, or null when that branch could not be read.
 */
function checkApiContract({ profile, uncommitted, ahead }) {
  const branch = DEPLOY_BRANCH[profile]
  const problems = []
  if (!branch) problems.push(`unknown profile "${profile}"`)
  if (uncommitted.length > 0) problems.push(`uncommitted changes in ${uncommitted.join(', ')}: the deployed API does not parse them yet`)
  if (ahead === null) problems.push(`could not read origin/${branch}, so it is unknown whether its API has this tree's offer parser`)
  else if (ahead.length > 0) problems.push(`${ahead.length} commit(s) touching the offer parser are not on origin/${branch} yet (${ahead.slice(0, 3).join(', ')}${ahead.length > 3 ? ', ...' : ''}): merge and deploy them first`)
  return { ok: problems.length === 0, problems, branch: branch ?? null }
}

module.exports = { API_CONTRACT_FILES, DEPLOY_BRANCH, checkApiContract }
