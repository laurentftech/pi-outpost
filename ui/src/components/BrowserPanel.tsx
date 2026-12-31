/** SPIKE: the page the agent has open, live, and in the user's hands when they want it. */
import { useEffect, useRef } from "react";
import type { BrowserInput, BrowserView } from "@pi-outpost/shared";
import { useBrowserFrame } from "../browserFrame";
import { requestButton, requestPrimaryButton } from "./requestStyles";

interface BrowserPanelProps {
  view: BrowserView;
  phone: boolean;
  onInput: (event: BrowserInput) => void;
  onGiveBack: () => void;
  onStop: () => void;
}

export function BrowserPanel({ view, phone, onInput, onGiveBack, onStop }: BrowserPanelProps) {
  const frame = useBrowserFrame();
  const screen = useRef<HTMLDivElement>(null);
  const moved = useRef(0);
  const yours = view.holder === "user";

  /** From the panel's pixels to the page's, whatever size the panel draws it at. */
  function at(event: { clientX: number; clientY: number }) {
    const box = screen.current!.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * view.width, y: ((event.clientY - box.top) / box.height) * view.height };
  }
  const latest = useRef({ at, onInput });
  latest.current = { at, onInput };

  // Not React's: its wheel listener is passive, and the panel itself would scroll.
  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      latest.current.onInput({ kind: "wheel", ...latest.current.at(event), dx: event.deltaX, dy: event.deltaY });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const button = (event: { button: number }) => (event.button === 2 ? "right" : "left") as "left" | "right";
  return (
    <aside
      aria-label="The agent's browser"
      data-testid="browser-panel"
      data-holder={view.holder}
      className={`${phone ? "absolute inset-0 z-[6]" : "w-1/2 shrink-0 border-l"} flex min-h-0 flex-col border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900`}
    >
      <header className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{view.title || view.address}</h2>
          <p className="truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">{view.address}</p>
        </div>
        {yours && (
          <button type="button" className={requestPrimaryButton} onClick={onGiveBack}>
            Give back to the agent
          </button>
        )}
        <button type="button" className={requestButton} onClick={onStop} title="Close the agent's browser now">
          Stop
        </button>
      </header>
      <div className="flex min-h-0 flex-1 items-start justify-center overflow-hidden p-3">
        <div
          ref={screen}
          role="application"
          aria-label="The page. Click or type to take it over."
          tabIndex={0}
          data-testid="browser-screen"
          className={`relative max-h-full w-full select-none overflow-hidden rounded bg-white shadow outline-none ring-2 ${yours ? "ring-emerald-500" : "ring-transparent focus-visible:ring-blue-500"}`}
          style={{ aspectRatio: `${view.width} / ${view.height}`, touchAction: "none" }}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            onInput({ kind: "mouse", type: "mousePressed", ...at(event), button: button(event) });
          }}
          onPointerUp={(event) => onInput({ kind: "mouse", type: "mouseReleased", ...at(event), button: button(event) })}
          onPointerMove={(event) => {
            if (!yours || event.timeStamp - moved.current < 40) return;
            moved.current = event.timeStamp;
            onInput({ kind: "mouse", type: "mouseMoved", ...at(event), button: "left" });
          }}
          onKeyDown={(event) => {
            if (["Shift", "Control", "Alt", "Meta", "Dead"].includes(event.key) || event.metaKey) return;
            // Tab leaves the panel until the user holds the page: a keyboard must be able to pass by.
            if (event.key === "Tab" && !yours) return;
            event.preventDefault();
            onInput({ kind: "key", key: event.key, modifiers: (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.shiftKey ? 8 : 0) });
          }}
        >
          {frame && <img src={`data:image/jpeg;base64,${frame}`} alt="" draggable={false} className="block h-full w-full" />}
          {view.pointer && !yours && (
            <span
              key={`${view.pointer.x},${view.pointer.y},${view.action}`}
              data-testid="browser-pointer"
              aria-hidden="true"
              className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 animate-[ping_0.6s_ease-out_1] rounded-full border-2 border-blue-600 bg-blue-500/40"
              style={{ left: `${(view.pointer.x / view.width) * 100}%`, top: `${(view.pointer.y / view.height) * 100}%`, animationFillMode: "forwards" }}
            />
          )}
        </div>
      </div>
      <footer role="status" data-testid="browser-status" className="border-t border-zinc-200 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
        {yours ? "You have the page. The agent waits; it will be told what you clicked, not what you typed." : (view.action ?? "The agent has the page. Click on it to take over.")}
        {view.said && <span className="ml-2 italic">The page said: “{view.said}”</span>}
      </footer>
    </aside>
  );
}
