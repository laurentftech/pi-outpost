/** SPIKE: the page's picture, outside the app's state: a frame must not redraw the conversation. */
import { useSyncExternalStore } from "react";

let frame: string | null = null;
const listeners = new Set<() => void>();
export function setBrowserFrame(next: string | null): void {
  frame = next;
  for (const listener of listeners) listener();
}
export const useBrowserFrame = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => frame);
