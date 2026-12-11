# Scenario coverage — ci-mac-runner-budget

One capability: `ci-runner-budget` (8 scenarios).

`scripts/ci-workflow.test.mjs` reads `.github/workflows/ci.yml` as committed and checks its shape. Its
shard test asks Playwright itself to list the suite whole and per shard. Its `CI ok` test runs the
job's own `jq` expression on the results GitHub would pass. `scripts/ci-rerun-unacquired.test.mjs`
drives the re-run decision on the job and annotation shapes GitHub returned for real runs. Each
structure test was checked against a broken workflow and failed: a macOS label added to a matrix,
`e2e` dropped from `CI ok`'s needs, the shard divisor changed to 4.

What no test here can show is the workflow on GitHub's runners. That proof is the PR's CI runs
(tasks 1.1 and 6.3).

## ci-runner-budget

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| OnlyOneJobRunsOnMacos | covered | `scripts/ci-workflow.test.mjs`, "OnlyOneJobRunsOnMacos". Every job whose lines carry a `macos-*` label, in `runs-on` or a matrix, is listed: the list must be `["macos"]`, and that job runs on `macos-latest`. |
| MacChecksAllReport | covered | `scripts/ci-workflow.test.mjs`, "MacChecksAllReport". The `macos` job has a step for each check: node-pty, `scripts/mxc-macos/test.sh`, `test:npm-install`, `sandbox-refusals-mxc-mac.spec.ts` and `test:webbench`. Each step is guarded by `!cancelled() && steps.install/build.outcome == 'success'`, not the default `success()`. |
| ShardsCoverTheSuite | covered | `scripts/ci-workflow.test.mjs`, "ShardsCoverTheSuite". The shard matrix is `1..N`, with `N` the divisor of the job's `--shard`. `playwright test --list` for each shard together equals the unsharded list, with no duplicate, and no shard is empty. |
| CiOkWaitsForEveryShard | covered | `scripts/ci-workflow.test.mjs`, "CiOkWaitsForEveryShard". `CI ok` needs every job gated by `changes` except the `mxc-windows` probe. Its `jq -e` expression, run by `jq`, passes on all-success results and fails when `e2e` is `failure` (GitHub's result for a matrix with one red job). |
| AnUnacquiredMacIsRetried | covered | `scripts/ci-rerun-unacquired.test.mjs`, "AnUnacquiredMacIsRetried". The jobs are shaped as in run 48858282790 attempt 1: cancelled, with "not acquired by Runner" and the macOS capacity notice. `rerun` is true and names both unacquired jobs. |
| ATestFailureIsNotRetried | covered | `scripts/ci-rerun-unacquired.test.mjs`, "ATestFailureIsNotRetried". One unacquired job and one e2e shard failing a test: `rerun` is false, and the reason names the failed shard. |
| ATimeoutOrManualCancelIsNotRetried | covered | `scripts/ci-rerun-unacquired.test.mjs`, "ATimeoutOrManualCancelIsNotRetried". A job cancelled with "exceeded the maximum execution time" (run 48662133627) and one cancelled by a person ("The operation was canceled."): `rerun` is false for both. |
| ASecondAttemptIsNotRetried | covered | `scripts/ci-rerun-unacquired.test.mjs`, "ASecondAttemptIsNotRetried". Attempt 2 with only unacquired jobs: `rerun` is false. The workflow's own `if:` also requires `run_attempt == 1`. |
