# Design

## Context

`.github/workflows/ci.yml` today asks for three `macos-latest` runners per run:

| Job | Mac work | Typical length |
|---|---|---|
| `browser` | build, Chromium e2e (326 tests, serial), cross-browser bench | 25.7 min (max 29.5, timeout 30) |
| `mxc-macos` | `scripts/mxc-macos/test.sh` (Seatbelt, MXC on Apple silicon) | 1.6 min |
| `npm-install (macos-latest)` | `npm run test:npm-install` | 2.2 min |

`browser` moved to macOS on 2026-11-11 because, in a Playwright container on Linux, node-pty had
to be compiled with a compiler `apt-get` fetched first, and Ubuntu's mirrors stopped resolving
from the container. That reason belongs to the container, not to Linux: `check (ubuntu-latest)`
installs and compiles node-pty on the plain runner on every run, without apt.

## Decisions

### D1 — One `macos` job

The three Mac jobs become one job, `macos`, with steps in this order: install (full `npm ci
--foreground-scripts`, a superset of what `mxc-macos` installed), native terminal binding, macOS
sandbox runners, npm install check, build, Apple-silicon e2e specs, cross-browser bench. Every
test step after the install uses `if: ${{ !cancelled() && steps.install.outcome == 'success' }}`,
so a red sandbox step still lets the bench report. The job fails when any of them failed.

Trade-off: the three results now share one job name. The step names say which part failed, and the
annotations already name the test.

`npm-install` keeps its matrix for Ubuntu and Windows.

### D2 — Chromium e2e on Linux, three shards

**Outcome (PR #677, run 48878673814):** on `ubuntu-latest`, node-pty installed, Chromium started without `--with-deps`, the e2e servers started without a sandbox runner, and the three shards passed in 6.5–7.5 min; `macos` took 8 min 15 after a 5-minute queue.

A new `e2e` job, matrix `shard: [1, 2, 3]`, on `ubuntu-latest`:
`npm ci --foreground-scripts`, `node -e "require('node-pty')"`, Chromium from the locked Playwright
(cached by version, as today), `npm run build`, `npm run test:e2e -- --shard=N/3`.

- Each shard has its own servers (global setup runs per Playwright invocation), so
  `workers: 1` — which protects one server's session store — still holds within a shard.
- No sandbox runner is installed: the e2e servers run with `allowBash: false` (the harness
  default), so nothing they do goes through landstrip. The first run confirms it.
- `sandbox-refusals-mxc-mac` skips off Apple silicon (`test.skip` on platform and arch); the
  `macos` job runs it by file, so it keeps running somewhere.
- The status-colour previews are captured by the shard that runs that spec and uploaded as
  `status-colour-previews-N`.

**To verify on the first push, before anything else is built on it:** Chromium starting on
`ubuntu-latest` without `--with-deps` (which would bring apt back). If a system library is
missing, the fallback is to install only those packages, retried, and to say so in the job; the
shards stay on Linux either way.

Three shards: ~19.5 min of tests become ~6.5 per shard plus ~5 of setup. More shards would mostly
add setup.

### D3 — Re-run an unserved run once

A workflow, `ci-rerun-unacquired.yml`, on `workflow_run` (`workflows: [CI]`, `types: [completed]`),
with `permissions: actions: write` and no checkout of the pull request's code:

1. Leaves unless the run concluded `failure` or `cancelled` and `run_attempt == 1`.
2. Lists the attempt's jobs and the annotations of each job that is neither `success` nor
   `skipped`.
3. `scripts/ci-rerun-unacquired.mjs` decides: re-run only when there is at least one such job,
   every such job except `CI ok` is `cancelled` with an annotation containing "not acquired by
   Runner", and `CI ok` failed only because of them.
4. If so, `gh run rerun <id> --failed`, and writes the jobs it re-ran to the step summary.

The decision is a pure function over the jobs and annotations JSON, tested with recorded shapes
(the cancellations of run 48858282790 attempt 1, the WebKit failure of its attempt 2, a timeout).

`workflow_run` runs the workflow file from the default branch: the re-run starts working once this
change is on `main`, and a pull request cannot change what it does.

Once only: `run_attempt == 1`. A Mac that is still missing on the second attempt is left for a
person, who can see the queue.

## Risks

- **Linux e2e shows something macOS did not.** Possible (fonts, file watching). A spec that
  passes on macOS and fails on Linux is a finding, fixed or explained in this change, not skipped.
- **The single Mac job is still a single point of waiting.** One wait instead of three, and one
  automatic retry. The remaining cost is the bench (~4 min) and the Mac-only suites.
- **Re-run noise.** A cancelled run on a pull request that was superseded by a new push is also
  "cancelled" — but by concurrency or by a person, without the "not acquired" annotation, so it is
  not re-run.
