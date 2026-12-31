/**
 * The page the agent has open in its browser, live, and in the user's hands when they want it: the first
 * click, scroll or key on it takes it from the agent, which waits until it is given back.
 *
 * What is shown is a picture. Everything done on it is sent to the page, at the place pointed at in the
 * page's own pixels, whatever the size it is drawn at.
 */
import { useEffect, useRef, type PointerEvent } from "react";
import type { BrowserInput, BrowserView } from "@pi-outpost/shared";
import { useBrowserFrame, type BrowserFrames } from "../browserFrames";
import { requestButton, requestPrimaryButton } from "./requestStyles";

interface BrowserPanelProps {
  view: BrowserView;
  frames: BrowserFrames;
  phone: boolean;
  onInput: (event: BrowserInput) => void;
  onGiveBack: () => void;
  onStop: () => void;
  onHide: () => void;
}

/** A finger that moved this far scrolls; one that stayed this long asks for the menu, a right click. */
const FINGER_MOVED = 8;
const FINGER_HELD_MS = 500;

interface Finger {
  id: number;
  x: number;
  y: number;
  scrolling: boolean;
  held: ReturnType<typeof setTimeout>;
  done: boolean;
}

export function BrowserPanel({ view, frames, phone, onInput, onGiveBack, onStop, onHide }: BrowserPanelProps) {
  const frame = useBrowserFrame(frames);
  const screen = useRef<HTMLDivElement>(null);
  const keyboard = useRef<HTMLTextAreaElement>(null);
  const moved = useRef(0);
  const finger = useRef<Finger | null>(null);
  const yours = view.holder === "user";

  /** From the panel's pixels to the page's. */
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
      // Lines or pages in some browsers: made pixels.
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      latest.current.onInput({ kind: "wheel", ...latest.current.at(event), dx: event.deltaX * unit, dy: event.deltaY * unit });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
      if (finger.current) clearTimeout(finger.current.held);
    };
  }, []);

  function click(place: { x: number; y: number }, button: "left" | "right") {
    for (const type of ["mousePressed", "mouseReleased"] as const) onInput({ kind: "mouse", type, ...place, button });
  }

  function fingerDown(event: PointerEvent) {
    // A second finger is no click: it ends the first one's.
    if (finger.current) {
      clearTimeout(finger.current.held);
      finger.current.done = true;
      return;
    }
    const place = at(event);
    const touch: Finger = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrolling: false,
      done: false,
      held: setTimeout(() => {
        touch.done = true;
        click(place, "right");
      }, FINGER_HELD_MS),
    };
    finger.current = touch;
  }

  function fingerMoved(event: PointerEvent) {
    const touch = finger.current;
    if (!touch || touch.id !== event.pointerId || touch.done) return;
    const dx = touch.x - event.clientX;
    const dy = touch.y - event.clientY;
    if (!touch.scrolling && Math.hypot(dx, dy) < FINGER_MOVED) return;
    clearTimeout(touch.held);
    touch.scrolling = true;
    touch.x = event.clientX;
    touch.y = event.clientY;
    const scale = view.width / screen.current!.getBoundingClientRect().width;
    onInput({ kind: "wheel", ...at(event), dx: dx * scale, dy: dy * scale });
  }

  function fingerUp(event: PointerEvent, cancelled = false) {
    const touch = finger.current;
    if (!touch || touch.id !== event.pointerId) return;
    clearTimeout(touch.held);
    finger.current = null;
    if (!cancelled && !touch.scrolling && !touch.done) click(at(event), "left");
  }

  const button = (event: { button: number }) => (event.button === 2 ? "right" : "left");
  const typeText = (text: string) => text && onInput({ kind: "text", text });

  return (
    <aside
      aria-label="The agent's browser"
      data-testid="browser-panel"
      data-holder={view.holder}
      className={`${phone ? "absolute inset-0 z-[6]" : "w-1/2 shrink-0 border-l"} flex min-h-0 flex-col border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900`}
    >
      <header className="flex flex-wrap items-center justify-end gap-2 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <div className="min-w-24 flex-1">
          <h2 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{view.title || view.address}</h2>
          <p className="truncate font-mono text-xs text-zinc-600 dark:text-zinc-400" title={view.address}>
            {view.address}
          </p>
        </div>
        {/* Kept in place while the agent has the page, as the foot is: a page that moved when taken over
            would put the second click beside its target. */}
        <button type="button" className={`${requestPrimaryButton} ${yours ? "" : "invisible"}`} disabled={!yours} onClick={onGiveBack}>
          Give back to the agent
        </button>
        {phone && (
          <button type="button" className={requestButton} aria-label="Type on the page" onClick={() => keyboard.current?.focus()}>
            <span aria-hidden>⌨</span>
          </button>
        )}
        <button type="button" className={requestButton} onClick={onHide} title="Hide the page: it stays open">
          Hide
        </button>
        <button type="button" className={requestButton} onClick={onStop} title="Close the agent's browser now">
          Stop
        </button>
      </header>
      {/* A container, so the page is drawn as large as fits, both ways, at its own proportions. */}
      <div className="m-3 flex min-h-0 flex-1 items-start justify-center" style={{ containerType: "size" }}>
        <div
          ref={screen}
          role="application"
          aria-label="The page. Click or type on it to take it over."
          tabIndex={0}
          data-testid="browser-screen"
          className={`relative select-none overflow-hidden rounded bg-white shadow outline-none ring-2 ${yours ? "ring-emerald-500" : "ring-transparent focus-visible:ring-blue-500"}`}
          style={{ width: `min(100cqw, calc(100cqh * ${view.width / view.height}))`, aspectRatio: `${view.width} / ${view.height}`, touchAction: "none" }}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            if (event.pointerType === "touch") return fingerDown(event);
            onInput({ kind: "mouse", type: "mousePressed", ...at(event), button: button(event) });
          }}
          onPointerUp={(event) => {
            if (event.pointerType === "touch") return fingerUp(event);
            onInput({ kind: "mouse", type: "mouseReleased", ...at(event), button: button(event) });
          }}
          onPointerCancel={(event) => fingerUp(event, true)}
          onPointerMove={(event) => {
            if (event.pointerType === "touch") return fingerMoved(event);
            if (!yours || event.timeStamp - moved.current < 40) return;
            moved.current = event.timeStamp;
            onInput({ kind: "mouse", type: "mouseMoved", ...at(event), button: "left" });
          }}
          onPaste={(event) => {
            event.preventDefault();
            typeText(event.clipboardData.getData("text/plain"));
          }}
          onKeyDown={(event) => {
            if (["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Dead", "Process", "Unidentified"].includes(event.key) || event.metaKey) return;
            // Tab leaves the panel until the user holds the page: a keyboard must be able to pass by.
            if (event.key === "Tab" && !yours) return;
            // Pasted by the browser, whose clipboard is the user's: see onPaste.
            if (event.ctrlKey && event.key.toLowerCase() === "v") return;
            event.preventDefault();
            event.stopPropagation();
            onInput({ kind: "key", key: event.key, modifiers: (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.shiftKey ? 8 : 0) });
          }}
        >
          {frame ? (
            <img data-testid="browser-frame" src={`data:image/jpeg;base64,${frame}`} alt="" draggable={false} className="block h-full w-full" />
          ) : (
            <p className="p-4 text-sm text-zinc-600">Opening…</p>
          )}
          {view.pointer && !yours && (
            <span
              key={`${view.pointer.x},${view.pointer.y},${view.action}`}
              data-testid="browser-pointer"
              aria-hidden="true"
              className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-blue-600 bg-blue-500/40"
              style={{ left: `${(view.pointer.x / view.width) * 100}%`, top: `${(view.pointer.y / view.height) * 100}%` }}
            />
          )}
        </div>
      </div>
      {phone && (
        // What raises a phone's keyboard, which names no key: each text it gives is sent, and it stays empty.
        <textarea
          ref={keyboard}
          aria-label="Text for the page"
          data-testid="browser-keyboard"
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className="fixed bottom-0 left-0 h-px w-px opacity-0"
          onKeyDown={(event) => {
            if (event.key !== "Backspace" && event.key !== "Enter") return;
            event.preventDefault();
            onInput({ kind: "key", key: event.key, modifiers: 0 });
          }}
          onInput={(event) => {
            if ((event.nativeEvent as InputEvent).isComposing) return;
            typeText(event.currentTarget.value);
            event.currentTarget.value = "";
          }}
          onCompositionEnd={(event) => {
            typeText(event.currentTarget.value);
            event.currentTarget.value = "";
          }}
        />
      )}
      <footer className="h-[3.25rem] shrink-0 border-t border-zinc-200 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
        <p role="status" data-testid="browser-status" className="line-clamp-2">
        {yours ? "You have the page; the agent waits. It is told what you click, not what you type, and can read the page, except passwords." : (view.action ?? "The agent has the page. Click on it to take it over.")}
        {view.said && <span className="ml-2 italic">The page said: “{view.said}”</span>}
        </p>
      </footer>
    </aside>
  );
}

/** What stands for the panel while it is hidden, or on a phone, where it would cover the conversation. */
export function BrowserStrip({ view, onShow, onStop }: { view: BrowserView; onShow: () => void; onStop: () => void }) {
  return (
    <div data-testid="browser-strip" className="mx-auto mb-2 flex max-w-3xl items-center gap-2 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
      <span className="min-w-0 flex-1 truncate">
        {view.holder === "user" ? "You have" : "The agent has"} <span className="font-mono text-xs">{view.address}</span> open
      </span>
      <button type="button" className="shrink-0 text-xs underline" onClick={onShow}>
        Show the page
      </button>
      <button type="button" className="shrink-0 text-xs underline" onClick={onStop}>
        Stop
      </button>
    </div>
  );
}
