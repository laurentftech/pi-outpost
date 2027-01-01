/**
 * The picture of the page in the agent's browser, kept beside the application's state: several come
 * each second while the page moves, and none of them may draw the conversation again.
 */
import { useSyncExternalStore } from "react";

export class BrowserFrames {
  private frame: string | null = null;
  private readonly listeners = new Set<() => void>();

  set(frame: string | null): void {
    if (frame === this.frame) return;
    this.frame = frame;
    for (const listener of this.listeners) listener();
  }

  readonly get = (): string | null => this.frame;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export const useBrowserFrame = (frames: BrowserFrames): string | null => useSyncExternalStore(frames.subscribe, frames.get);
