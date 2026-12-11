/**
 * The two statistics the report needs, kept small and exact.
 *
 * - A pass rate is shown with its Wilson interval: unlike the normal approximation it stays
 *   inside 0–100 % and behaves at the small counts a benchmark of tens of tasks produces.
 * - Two configurations are compared task by task on the tasks both ran (a paired comparison),
 *   with an exact two-sided sign test on the tasks where they differ. Pairing removes the
 *   task-to-task spread from the comparison, which is what lets two close models be told apart.
 */

/** 95 % Wilson score interval for `passes` out of `trials`, as fractions. */
export function wilson(passes: number, trials: number, z = 1.959964): { low: number; high: number } {
  if (trials === 0) return { low: 0, high: 1 };
  const p = passes / trials;
  const z2 = z * z;
  const centre = (p + z2 / (2 * trials)) / (1 + z2 / trials);
  const spread = (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / (1 + z2 / trials);
  return { low: Math.max(0, centre - spread), high: Math.min(1, centre + spread) };
}

/** ln(n!) by summation: n stays in the hundreds here, so exactness costs nothing. */
function logFactorial(n: number): number {
  let sum = 0;
  for (let i = 2; i <= n; i++) sum += Math.log(i);
  return sum;
}

/** Exact two-sided sign test: the probability of a split at least this uneven if both were equal. */
export function signTest(wins: number, losses: number): number {
  const n = wins + losses;
  if (n === 0) return 1;
  const k = Math.min(wins, losses);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(logFactorial(n) - logFactorial(i) - logFactorial(n - i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

export interface PairedComparison {
  tasks: number;
  /** Tasks where A passed more of its trials than B, and the reverse. */
  wins: number;
  losses: number;
  ties: number;
  p: number;
}

/** `a` and `b` map a task to its pass rate over that configuration's trials. */
export function pairedComparison(a: Map<string, number>, b: Map<string, number>): PairedComparison {
  let wins = 0;
  let losses = 0;
  let ties = 0;
  for (const [task, rateA] of a) {
    const rateB = b.get(task);
    if (rateB === undefined) continue;
    if (rateA > rateB) wins += 1;
    else if (rateA < rateB) losses += 1;
    else ties += 1;
  }
  return { tasks: wins + losses + ties, wins, losses, ties, p: signTest(wins, losses) };
}
