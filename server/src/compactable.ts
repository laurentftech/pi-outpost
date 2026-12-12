/**
 * Would `/compact` have anything to summarize? pi answers only by trying: `compact()` aborts, then
 * throws "Nothing to compact (session too small)" or "Already compacted". Its own preparation is not
 * exported, so its rule is applied here with the parts that are. compactable.test.ts holds this
 * against pi's function, so an upgrade that changes the rule fails there.
 */
import { buildSessionProjection, estimateTokens, type ProjectedSessionEntry, type SessionEntry } from "@earendil-works/pi-coding-agent";

type Message = ProjectedSessionEntry["messages"][number];

/** A tool's result follows its call: pi never cuts there, nor at the system prompt. */
const canStartTheKeptPart = (message: Message) => message.role !== "toolResult" && message.role !== "system";

/** @param branch the entries from the root to the current leaf */
export function isCompactable(branch: SessionEntry[], keepRecentTokens: number): boolean {
  if (branch.at(-1)?.type === "compaction") return false;
  const projected = buildSessionProjection(branch).entries;
  const previous = projected.findIndex((entry) => entry.sourceEntry.type === "compaction" && entry.messages.length > 0);
  const entries = projected.slice(previous + 1);

  // The most recent part, kept as it is: from the end back to the first entry reaching the budget.
  let reached = -1;
  let tokens = 0;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    tokens += entries[index]!.messages.reduce((sum, message) => sum + estimateTokens(message), 0);
    if (tokens >= keepRecentTokens) {
      reached = index;
      break;
    }
  }
  const cuts = entries.flatMap((entry, index) =>
    entry.sourceEntry.type !== "compaction" && entry.messages.some(canStartTheKeptPart) ? [index] : [],
  );
  if (cuts.length === 0) return false;
  const cut = reached < 0 ? cuts[0]! : (cuts.find((index) => index >= reached) ?? cuts.at(-1)!);
  return entries
    .slice(0, cut)
    .some((entry) => entry.sourceEntry.type !== "compaction" && entry.messages.some((message) => message.role !== "system"));
}
