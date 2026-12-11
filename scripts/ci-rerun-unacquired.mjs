// Re-runs a CI run once when its only failures are jobs GitHub never gave a runner.
//
// macOS runners are scarce: a job GitHub cannot place within 15 minutes is cancelled with
// "The job was not acquired by Runner of type hosted even after multiple attempts", and
// `CI ok` fails after it. Nothing in the change is wrong, and a person re-ran such runs by
// hand. This does it once, for the first attempt only; anything else — a test failure, a
// timeout, a cancellation by a person — is left alone, since a re-run would hide it or
// repeat it. Run by .github/workflows/ci-rerun-unacquired.yml.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The job that only reports on the others: its failure follows theirs. */
export const SUMMARY_JOB = "CI ok";
const UNACQUIRED = /not acquired by Runner/i;

/**
 * Whether to re-run, from one attempt's jobs.
 * @param {{ attempt: number, jobs: { name: string, conclusion: string | null, annotations: string[] }[] }} run
 * @returns {{ rerun: boolean, reason: string, unacquired: string[] }}
 */
export function decideRerun({ attempt, jobs }) {
  if (attempt !== 1) return { rerun: false, reason: `attempt ${attempt}: only a first attempt is re-run`, unacquired: [] };
  const failed = jobs.filter((job) => job.conclusion !== "success" && job.conclusion !== "skipped" && job.name !== SUMMARY_JOB);
  if (failed.length === 0) return { rerun: false, reason: "no job failed but the summary", unacquired: [] };
  const other = failed.filter((job) => job.conclusion !== "cancelled" || !job.annotations.some((message) => UNACQUIRED.test(message)));
  if (other.length > 0) {
    return { rerun: false, reason: `not only unacquired: ${other.map((job) => `${job.name} (${job.conclusion})`).join(", ")}`, unacquired: [] };
  }
  const unacquired = failed.map((job) => job.name);
  return { rerun: true, reason: `never given a runner: ${unacquired.join(", ")}`, unacquired };
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8" });
}

function attemptJobs(repo, runId, attempt) {
  const pages = JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`]));
  return pages.flatMap((page) => page.jobs).map((job) => ({
    name: job.name,
    conclusion: job.conclusion,
    annotations:
      job.conclusion === "success" || job.conclusion === "skipped"
        ? []
        : JSON.parse(gh(["api", `repos/${repo}/check-runs/${job.id}/annotations?per_page=100`])).map((annotation) => annotation.message),
  }));
}

function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const runId = process.env.RUN_ID;
  const attempt = Number(process.env.RUN_ATTEMPT);
  if (!repo || !runId || !attempt) throw new Error("GITHUB_REPOSITORY, RUN_ID and RUN_ATTEMPT are required");
  const decision = decideRerun({ attempt, jobs: attemptJobs(repo, runId, attempt) });
  const line = `${decision.rerun ? "Re-running" : "Not re-running"} run ${runId}: ${decision.reason}`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  if (decision.rerun) gh(["run", "rerun", runId, "--failed", "--repo", repo]);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
