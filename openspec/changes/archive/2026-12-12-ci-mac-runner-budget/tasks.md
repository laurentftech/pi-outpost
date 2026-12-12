# Tasks

## 1. Verify the risky assumption first

- [x] 1.1 On a draft PR, one `e2e` shard on `ubuntu-latest`: node-pty installs, Chromium starts without `--with-deps`, the e2e servers start without a sandbox runner. Record the outcome in design.md (D2).

## 2. Chromium e2e on Linux

- [x] 2.1 New `e2e` job, matrix `shard: [1, 2, 3]`, Chromium cached by Playwright version, `npm run test:e2e -- --shard=N/3`.
- [x] 2.2 Status-colour previews uploaded per shard (`status-colour-previews-N`); failure reports per shard.
- [x] 2.3 Every spec that newly fails on Linux is fixed or explained here — none is skipped to get green.

## 3. One macOS job

- [x] 3.1 `macos` job: full install, node-pty, `scripts/mxc-macos/test.sh`, `test:npm-install`, build, `e2e/sandbox-refusals-mxc-mac.spec.ts`, `test:webbench`; each test step `!cancelled() && install succeeded`.
- [x] 3.2 Remove `browser`, `mxc-macos`, and `macos-latest` from `npm-install`'s matrix; timeouts sized from the first green runs.
- [x] 3.3 `CI ok` needs `changes, check, npm-install, e2e, macos, mxc-linux`.

## 4. Automatic re-run

- [x] 4.1 `scripts/ci-rerun-unacquired.mjs`: pure decision over jobs + annotations + attempt.
- [x] 4.2 `scripts/ci-rerun-unacquired.test.mjs`: the four scenarios, from recorded shapes (run 48858282790 attempts 1 and 2, a timeout, a manual cancel).
- [x] 4.3 `.github/workflows/ci-rerun-unacquired.yml` on `workflow_run`, `actions: write`, no PR checkout, pinned actions.

## 5. Structure checks

- [x] 5.1 `scripts/ci-workflow.test.mjs`: one macOS job, Mac steps present and guarded, `CI ok` needs every test job.
- [x] 5.2 Shard coverage: `playwright test --list` over the shards equals the unsharded list (in the `e2e` job or a script test).

## 6. Docs and coverage

- [x] 6.1 `docs/development.md` (where browser tests run), `docs/quality.md` (`CI ok`'s jobs, the automatic re-run).
- [x] 6.2 `scenario-coverage.md`; `npm run check:scenarios`; `openspec validate --strict`.
- [x] 6.3 Two green CI runs with the new jobs: 48878673814 (#677), then 48884186027 attempt 3 (#676) and 48891727121 (#678). Job lengths: design.md, D2.

## 7. Follow-ups, each its own change, started right after this one

- [ ] 7.1 `[webkit] e2e/document-tool-resume.spec.ts:24` — reproduce in WebKit locally (repeat on its own server), find the race, fix it.
- [ ] 7.2 `e2e/tool-progress.spec.ts:10` — bar never visible on run 48858282790 attempt 3; check whether a fast scripted tool can finish before the first visible frame, fix test or UI.
