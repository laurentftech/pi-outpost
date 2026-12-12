import { createContext, useContext, useEffect, useId, useRef } from "react";
import { actingControl, returnFocus } from "./pressedControl";

/**
 * What is open over the conversation on a phone, in the order it was opened, and the browser history
 * that mirrors it: one entry per layer, so the system's back gesture closes the top one instead of
 * leaving the page.
 *
 * The interface's own state stays the only truth about what is open. A layer registers while it is
 * shown and is asked to close itself; the stack never decides what is rendered. History follows: a
 * layer gets its entry as it opens, so a back that comes at once closes that layer and not the one
 * under it. Entries are taken away a tick after the last change, so a layer replaced by another, or
 * several taps in a row, cost none. Entries keep the page's address, which the sign-in and pairing
 * fragments and shared links depend on.
 */
interface Layer {
  id: string;
  close: () => void;
}

export interface LayerStack {
  open(id: string, close: () => void): void;
  remove(id: string): void;
  /** Close the topmost layer. False when none is open. */
  closeTop(): boolean;
  readonly size: number;
  /** Listen to the window's history. Returns the way to stop. */
  attach(): () => void;
}

const KEY = "piOutpostLayer";
/**
 * A `history.go` that never answers (an entry the browser dropped) must not block the next one. Given
 * up too early, its answer would pass for the reader going back and close what was opened meanwhile:
 * a busy device can take more than half a second.
 */
const GO_TIMEOUT_MS = 3000;

const depthOf = (state: unknown): number => {
  const depth = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof depth === "number" && Number.isInteger(depth) && depth > 0 ? depth : 0;
};

export function createLayerStack(view: Window = window): LayerStack {
  const layers: Layer[] = [];
  let depth = 0;
  let going: ReturnType<typeof setTimeout> | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let attached = false;

  const stateAt = (at: number) => ({ ...(view.history.state as Record<string, unknown> | null), [KEY]: at });

  function pushEntries(): void {
    while (attached && going === undefined && depth < layers.length) {
      depth += 1;
      view.history.pushState(stateAt(depth), "");
    }
  }

  function sync(): void {
    scheduled = undefined;
    if (!attached || going !== undefined) return;
    pushEntries();
    if (depth > layers.length) {
      const target = layers.length;
      going = setTimeout(() => {
        going = undefined;
        depth = target;
        view.history.replaceState(stateAt(depth), "");
        schedule();
      }, GO_TIMEOUT_MS);
      view.history.go(target - depth);
    }
  }

  function schedule(): void {
    if (scheduled === undefined && attached) scheduled = setTimeout(sync, 0);
  }

  function onPopState(event: PopStateEvent): void {
    depth = depthOf(event.state);
    if (going !== undefined) {
      // Our own step back: what is open already says where it should end.
      clearTimeout(going);
      going = undefined;
      pushEntries();
    } else {
      // The reader went back: everything above that entry closes, the topmost first. One that
      // refuses (unsaved changes it asked about) is still open, and gets its entry again.
      for (const layer of layers.slice(depth).reverse()) layer.close();
    }
    schedule();
  }

  return {
    open(id, close) {
      const known = layers.find((layer) => layer.id === id);
      if (known) known.close = close;
      else layers.push({ id, close });
      if (depth < layers.length) pushEntries();
      else schedule();
    },
    remove(id) {
      const index = layers.findIndex((layer) => layer.id === id);
      if (index >= 0) layers.splice(index, 1);
      schedule();
    },
    closeTop() {
      const top = layers.at(-1);
      top?.close();
      return top !== undefined;
    },
    get size() {
      return layers.length;
    },
    attach() {
      attached = true;
      // Reloaded with something open: those entries are still behind this one, and nothing is open.
      depth = depthOf(view.history.state);
      view.addEventListener("popstate", onPopState);
      schedule();
      return () => {
        attached = false;
        clearTimeout(going);
        clearTimeout(scheduled);
        going = scheduled = undefined;
        view.removeEventListener("popstate", onPopState);
      };
    },
  };
}

export const PhoneLayersContext = createContext<LayerStack | null>(null);

/** Register what this component shows as a layer, while `active`. Outside the phone layout, nothing. */
export function usePhoneLayer(active: boolean, close: () => void): void {
  useLayerOf(useContext(PhoneLayersContext), active, close);
}

/** The same for the component that provides the stack, which its own context does not reach. */
export function useLayerOf(stack: LayerStack | null, active: boolean, close: () => void): void {
  const id = useId();
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active || !stack) return;
    const opener = actingControl();
    stack.open(id, () => latest.current());
    return () => {
      stack.remove(id);
      returnFocus(opener);
    };
  }, [active, stack, id]);
}
