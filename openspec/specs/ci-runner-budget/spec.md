# ci-runner-budget Specification

## Purpose
Keep CI dependent on as few scarce macOS runners as possible, without testing less, and retry a run only when a runner was never assigned.

## Requirements

### Requirement: OneMacPerRun

The CI workflow SHALL request at most one macOS runner per run. Every check that needs a Mac (the
native terminal binding, the macOS sandbox runners, the npm install check on macOS, the
cross-browser bench and the Apple-silicon e2e specs) SHALL run in that one job, and each check
SHALL run even when an earlier check of the job failed, as long as the install succeeded.

#### Scenario: OnlyOneJobRunsOnMacos
- **GIVEN** the CI workflow
- **WHEN** its jobs are read
- **THEN** exactly one job has `runs-on` a macOS label, and no matrix of any job includes one

#### Scenario: MacChecksAllReport
- **GIVEN** the macOS job
- **WHEN** its steps are read
- **THEN** the sandbox runners, the npm install check, the Apple-silicon e2e specs and the cross-browser bench are each a step, and each runs unless the run was cancelled or the install failed

### Requirement: ChromiumE2eRunsShardedOnLinux

The Chromium e2e suite SHALL run on Linux runners, split by Playwright's `--shard` across several
jobs, each with its own servers, so that together the shards run every test of `npm run test:e2e`
exactly once.

#### Scenario: ShardsCoverTheSuite
- **GIVEN** the e2e job's shard count and the tests `npm run test:e2e` lists
- **WHEN** each shard's tests are listed with `--shard=N/count`
- **THEN** every test appears in exactly one shard

#### Scenario: CiOkWaitsForEveryShard
- **GIVEN** a run in which one e2e shard failed and every other job passed
- **WHEN** `CI ok` evaluates the results
- **THEN** `CI ok` fails

### Requirement: UnservedRunsAreRetriedOnce

When a CI run's first attempt fails only because GitHub could not give one or more of its jobs a
runner, the failed jobs SHALL be re-run once without a person. Any other failure SHALL NOT be
re-run automatically.

#### Scenario: AnUnacquiredMacIsRetried
- **GIVEN** a first attempt whose only failures are jobs cancelled with "not acquired by Runner" and `CI ok` failing after them
- **WHEN** the re-run decision is made
- **THEN** the run's failed jobs are re-run

#### Scenario: ATestFailureIsNotRetried
- **GIVEN** a first attempt in which one job was unacquired and another failed a test
- **WHEN** the re-run decision is made
- **THEN** nothing is re-run

#### Scenario: ATimeoutOrManualCancelIsNotRetried
- **GIVEN** a first attempt whose only failure is a job cancelled for exceeding its time limit, or cancelled by a person
- **WHEN** the re-run decision is made
- **THEN** nothing is re-run

#### Scenario: ASecondAttemptIsNotRetried
- **GIVEN** a second attempt whose only failures are unacquired jobs
- **WHEN** the re-run decision is made
- **THEN** nothing is re-run
