import { useEffect, useRef } from "react";

/**
 * Calls `leave` when another project takes the place of the one shown. The first one arriving is no
 * such change: the interface is usable before the server's first message, and what the user opened
 * meanwhile stays.
 */
export function useProjectLeft(key: string | null, leave: () => void): void {
  const shown = useRef(key);
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    const previous = shown.current;
    if (key === null || key === previous) return;
    shown.current = key;
    if (previous !== null) latest.current();
  }, [key]);
}
