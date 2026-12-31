// Holds a CI deploy until the workflow's `check` job (type check + tests) has passed. It runs at the end of the
// site's build command, so the build and the checks run side by side, but SST uploads no code unless this exits 0.
const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GH_TOKEN } = process.env
const url = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/jobs?per_page=100`
const deadline = Date.now() + 10 * 60_000

let conclusion
while (!conclusion && Date.now() < deadline) {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${GH_TOKEN}` }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`GitHub API answered ${res.status}`)
    conclusion = (await res.json()).jobs.find((j) => j.name === 'check')?.conclusion
  } catch (err) {
    console.warn(`wait-for-check: ${err.message}, retrying`)
  }
  if (!conclusion) await new Promise((r) => setTimeout(r, 3000))
}
console.log(`wait-for-check: check ${conclusion ?? 'did not finish in 10 minutes'}`)
process.exitCode = conclusion === 'success' ? 0 : 1
