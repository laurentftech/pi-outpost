/**
 * What the conversation shows.
 *
 * The values here are in *shown* semantics — `tools: true` means tool cards are
 * in the list — because that is what the filter menu presents, and a menu whose
 * checkboxes mean "hide this" reads as a double negative.
 *
 * The stored keys are the opposite polarity, and deliberately so: the tool
 * filter shipped as `pi-outpost:hide-tools`, and inverting the stored value
 * would silently flip the preference of everyone who already set it. The
 * inversion happens here, once, at the boundary.
 */
export type ConversationFilterKind = "tools" | "reasoning" | "steps";

/** True means the kind is shown; for `steps`, that each has its own card rather than a shared row, and a reasoning its whole text. */
export type ConversationFilters = Record<ConversationFilterKind, boolean>;

const HIDE_KEYS: Record<Exclude<ConversationFilterKind, "steps">, string> = {
  tools: "pi-outpost:hide-tools",
  reasoning: "pi-outpost:hide-reasoning",
};

/** The one preference that is off until chosen, so it is stored as what it is. */
const EACH_STEP_KEY = "pi-outpost:each-step";

export const CONVERSATION_FILTER_KINDS: ConversationFilterKind[] = ["tools", "reasoning", "steps"];

export const CONVERSATION_FILTER_LABELS: Record<ConversationFilterKind, string> = {
  tools: "Tool calls",
  reasoning: "Reasoning",
  steps: "Steps and reasoning unfolded",
};

/**
 * Storage can throw outright — a private window, a browser set to block site
 * data, an embed on a third-party origin. Showing everything is the right answer
 * there: it is what an unconfigured browser sees, and it loses nothing.
 */
function stored(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function readConversationFilters(): ConversationFilters {
  return { tools: !stored(HIDE_KEYS.tools), reasoning: !stored(HIDE_KEYS.reasoning), steps: stored(EACH_STEP_KEY) };
}

/** Writes one kind's preference; the other's key is never touched. */
export function persistConversationFilter(kind: ConversationFilterKind, shown: boolean): void {
  try {
    if (kind === "steps") localStorage.setItem(EACH_STEP_KEY, shown ? "1" : "0");
    else localStorage.setItem(HIDE_KEYS[kind], shown ? "0" : "1");
  } catch {
    // Storage unavailable — the filter still works for this session.
  }
}

/** How many kinds are hidden, for the closed menu's own label. Folded steps are not: their row says they are there. */
export function hiddenCount(filters: ConversationFilters): number {
  return CONVERSATION_FILTER_KINDS.filter((kind) => kind !== "steps" && !filters[kind]).length;
}
