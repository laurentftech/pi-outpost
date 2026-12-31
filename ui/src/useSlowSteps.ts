/**
 * The running calls that have lasted long enough to deserve their own card.
 *
 * Most calls end within milliseconds: a card for each, folded away as it ends, only flickers. One
 * that lasts is shown, with its live output; once shown it stays long enough to be read.
 */
import { useEffect, useRef, useState } from "react";
import type { ChatItem } from "@pi-outpost/shared";

export const SLOW_STEP_MS = 2_000;
export const SLOW_STEP_STAYS_MS = 2_000;

export function useSlowSteps(items: readonly ChatItem[]): ReadonlySet<string> {
  const [slow, setSlow] = useState<ReadonlySet<string>>(new Set());
  /** The wait under way for each call: to show it, then to fold it. */
  const waits = useRef(new Map<string, { until: "shown" | "folded"; timer: ReturnType<typeof setTimeout> }>());
  const shownAt = useRef(new Map<string, number>());

  useEffect(() => {
    const running = new Set<string>();
    for (const item of items) if (item.kind === "tool" && item.running) running.add(item.toolCallId);
    const wait = (id: string, until: "shown" | "folded", ms: number, then: () => void) => {
      const timer = setTimeout(() => {
        waits.current.delete(id);
        then();
      }, ms);
      waits.current.set(id, { until, timer });
    };
    for (const id of running) {
      if (waits.current.has(id) || shownAt.current.has(id)) continue;
      wait(id, "shown", SLOW_STEP_MS, () => {
        shownAt.current.set(id, Date.now());
        setSlow((current) => new Set(current).add(id));
      });
    }
    for (const [id, { until, timer }] of [...waits.current]) {
      if (until === "folded" || running.has(id)) continue;
      clearTimeout(timer);
      waits.current.delete(id);
    }
    for (const [id, since] of shownAt.current) {
      if (running.has(id) || waits.current.has(id)) continue;
      wait(id, "folded", Math.max(0, since + SLOW_STEP_STAYS_MS - Date.now()), () => {
        shownAt.current.delete(id);
        setSlow((current) => new Set([...current].filter((each) => each !== id)));
      });
    }
  }, [items]);

  useEffect(() => {
    const pending = waits.current;
    return () => {
      for (const { timer } of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  return slow;
}
