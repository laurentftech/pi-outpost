// The decision behind .github/workflows/ci-rerun-unacquired.yml, on the shapes GitHub returned
// for real runs: run 48858282790 (attempt 1 never got a Mac, attempt 2 failed a WebKit test),
// run 48662133627 (a job over its time limit) and a run cancelled by a person.
import assert from "node:assert/strict";
import test from "node:test";
import { decideRerun } from "./ci-rerun-unacquired.mjs";

const NOT_ACQUIRED = "The job was not acquired by Runner of type hosted even after multiple attempts";
const MAC_NOTICE = "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.";
const passed = (name) => ({ name, conclusion: "success", annotations: [] });
const summaryFailed = { name: "CI ok", conclusion: "failure", annotations: ["Process completed with exit code 1."] };
const unacquired = (name) => ({ name, conclusion: "cancelled", annotations: [NOT_ACQUIRED, MAC_NOTICE] });

test("AnUnacquiredMacIsRetried", () => {
  const decision = decideRerun({
    attempt: 1,
    jobs: [passed("changes"), passed("check (ubuntu-latest)"), unacquired("macos"), unacquired("npm-install (macos-latest)"), summaryFailed],
  });
  assert.equal(decision.rerun, true);
  assert.deepEqual(decision.unacquired, ["macos", "npm-install (macos-latest)"]);
});

test("ATestFailureIsNotRetried", () => {
  const decision = decideRerun({
    attempt: 1,
    jobs: [
      unacquired("macos"),
      { name: "e2e (2)", conclusion: "failure", annotations: ["1 failed", "Process completed with exit code 1."] },
      summaryFailed,
    ],
  });
  assert.equal(decision.rerun, false);
  assert.match(decision.reason, /e2e \(2\) \(failure\)/);
});

test("ATimeoutOrManualCancelIsNotRetried", () => {
  const timedOut = {
    name: "macos",
    conclusion: "cancelled",
    annotations: ["The job has exceeded the maximum execution time of 30m0s", "The operation was canceled.", MAC_NOTICE],
  };
  const byPerson = { name: "macos", conclusion: "cancelled", annotations: ["The operation was canceled."] };
  for (const job of [timedOut, byPerson]) {
    const decision = decideRerun({ attempt: 1, jobs: [passed("changes"), job, summaryFailed] });
    assert.equal(decision.rerun, false, job.annotations[0]);
  }
});

test("ASecondAttemptIsNotRetried", () => {
  const decision = decideRerun({ attempt: 2, jobs: [unacquired("macos"), summaryFailed] });
  assert.equal(decision.rerun, false);
});

test("a run whose only failure is the summary is not re-run", () => {
  assert.equal(decideRerun({ attempt: 1, jobs: [passed("changes"), summaryFailed] }).rerun, false);
});
