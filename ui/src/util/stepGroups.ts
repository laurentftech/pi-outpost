/**
 * The agent's steps between two pieces of its answer, folded into one row.
 *
 * A group is a run of consecutive tool calls, and of messages holding only reasoning, that no
 * text or other item interrupts. Folding hides items where they stand: nothing is moved or
 * unmounted, so a card keeps the state its reader gave it.
 */
import type { ChatItem } from "@pi-outpost/shared";
import { selectPresentation } from "../presentations/registry";
import type { ToolItem } from "../presentations/types";

export interface StepGroup {
  /** Index of the item the row is drawn above. */
  at: number;
  /** The calls the row stands for: finished, or running since too little to be shown. */
  steps: ToolItem[];
}

/** Each step a group's row can hide, by its index in the conversation. */
export type StepGroups = ReadonlyMap<number, StepGroup>;

/** One row for one call would save nothing. */
const MIN_STEPS = 2;

/** Asked again on every streamed token, and some presentations parse the whole output to answer. */
const ownResult = new WeakMap<ToolItem, boolean>();

/** Whether the card shows what the call was for — an edit, a picture, a figure, an app — unasked. */
function showsItsResult(item: ToolItem): boolean {
  let shows = ownResult.get(item);
  if (shows === undefined) {
    shows = (item.images?.length ?? 0) > 0 || (item.imagesOmitted ?? 0) > 0 || selectPresentation(item).startsExpanded === true;
    ownResult.set(item, shows);
  }
  return shows;
}

/** A message with no answer in it: a turn's bare tool calls, or its reasoning alone. */
const saysNothing = (item: ChatItem) =>
  item.kind === "assistant" && !item.errorMessage && item.blocks.every((block) => block.type === "thinking" || block.text.trim() === "");

/**
 * `live` is whether the agent is at work: its last message is then still being written.
 * The run it is in has its row from the first call: a card that gave way to a row at the second
 * would only flicker. `apart` names the calls that keep their own card: those the reader used on
 * it, which do not fold under them, and those that have been running for long.
 */
export function groupSteps(items: readonly ChatItem[], live: boolean, apart: ReadonlySet<string>): StepGroups {
  const groups = new Map<number, StepGroup>();
  let foldable: number[] = [];
  let steps: ToolItem[] = [];

  const close = (least = MIN_STEPS) => {
    if (steps.length >= least) {
      const group: StepGroup = { at: foldable[0]!, steps };
      for (const index of foldable) groups.set(index, group);
    }
    foldable = [];
    steps = [];
  };

  items.forEach((item, index) => {
    if (item.kind === "tool") {
      if ((item.running && !live) || apart.has(item.toolCallId) || showsItsResult(item)) return;
      foldable.push(index);
      steps.push(item);
    } else if (saysNothing(item)) {
      const writing = live && index === items.length - 1;
      if (!writing && item.kind === "assistant" && item.blocks.length > 0) foldable.push(index);
    } else {
      close();
    }
  });
  close(live ? 1 : MIN_STEPS);
  return groups;
}
