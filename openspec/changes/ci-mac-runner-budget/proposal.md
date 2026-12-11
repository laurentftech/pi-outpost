# Proposal

## Why

CI is re-run by hand far too often, and most re-runs are spent waiting on a Mac. Over the 60 CI
runs from 2026-11-27 to 2026-12-11:

- **No Mac.** 18 macOS jobs, on 8 runs, were cancelled by GitHub after 15 minutes without a
  runner: *"The job was not acquired by Runner of type hosted even after multiple attempts"*,
  next to *"Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer
  queue times."* One run (`deps/pi-1.9.1`) lost three attempts in a row. Every run asks for three
  Macs (`browser`, `mxc-macos`, `npm-install (macos-latest)`); one of them left unserved fails
  `CI ok`, and a re-run asks for all of them again.
- **The browser job is too long for its limit.** A successful `browser` takes 25.7 minutes
  (median) and up to 29.5, under a 30-minute ceiling it hit three times. Its 326 Chromium e2e
  tests run one after another (`workers: 1`, one shared server) for about 19.5 minutes, on the
  scarcest runner there is.
- **Real flakes are few.** Four test failures: `[webkit] e2e/document-tool-resume.spec.ts:24`
  twice, `e2e/notifications.spec.ts:16` and `e2e/mcp-poster-app.spec.ts:17` once each.

## What Changes

- **One Mac per run.** A single `macos` job does what needs a Mac: the native terminal binding,
  the macOS sandbox runners (today's `mxc-macos`), the npm install check on macOS (today's
  `npm-install (macos-latest)`), the cross-browser bench (Chromium, Firefox, WebKit) and the e2e
  specs that only mean something on Apple silicon (`sandbox-refusals-mxc-mac`). Each part runs
  even when an earlier one failed, so one red step does not hide the others.
- **Chromium e2e moves to Linux, split across shards.** A new `e2e` job runs `npm run test:e2e`
  on `ubuntu-latest` (a plain runner, not a Playwright container), with Playwright's `--shard`
  over three machines, each with its own servers. Linux runners are plentiful, and each shard runs
  about a third of the suite.
- **An unserved Mac is retried once, automatically.** A workflow triggered when CI completes
  re-runs the failed jobs of a run's first attempt when, and only when, every failure is a
  cancellation GitHub explains by "not acquired by Runner". A test failure, a timeout or a manual
  cancellation is never re-run.
- `CI ok` needs the new jobs; the browser and macOS jobs are bounded by new timeouts sized to their
  new length.

## Non-goals

- The two flakes are fixed as their own changes, right after this one: this one makes failures
  cheaper, it does not make them disappear. No `retries` are added to Playwright, which would hide
  races (`e2e/playwright.config.ts` says why).
  - `[webkit] e2e/document-tool-resume.spec.ts:24` — failed on run 47630593341 and on run
    48858282790 attempt 2 (PR #676).
  - `e2e/tool-progress.spec.ts:10` — the progress bar never appeared (`getByRole('progressbar')`
    not found in 10 s) on run 48858282790 attempt 3, after passing on the same commit in attempt 2;
    first failure in the 60 runs measured. The test already notes a slow runner once missed the
    full bar.
- `check` and `mxc-windows` are unchanged.

## Capabilities

### New Capabilities

- `ci-runner-budget`: which CI work needs a Mac, how the Chromium e2e suite is split, and when a
  run is re-run without a person.

## Impact

- `.github/workflows/ci.yml` (jobs `browser`, `mxc-macos`, `npm-install`, new `e2e` and `macos`,
  `CI ok`), new `.github/workflows/ci-rerun-unacquired.yml`.
- New `scripts/ci-rerun-unacquired.mjs` (the decision, testable) and its test; a check over
  `ci.yml` in `scripts/`.
- Docs: `docs/development.md` (where the browser jobs run), `docs/quality.md` (the jobs `CI ok`
  waits on, the automatic re-run).
- Branch rules unchanged: they require `CI ok` only.
