/**
 * The conversation seen from its margin: one mark per message of the user, those of the exchanges
 * on screen highlighted, a click to go to one.
 *
 * It reads the transcript's geometry instead of keeping its own: a diagram that finishes drawing or
 * a row that unfolds moves the messages without any item changing. It takes no room: where the
 * margin cannot hold it, it is not there.
 */
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { ChatItem } from "@pi-outpost/shared";

export interface MapMark {
  /** Position in the conversation's items: what a jump takes. */
  index: number;
  title: string;
}

/** Room the marks need left of the text. */
const MARGIN_PX = 32;
/** An exchange that only shows its last line at the top of the view is not the one being read. */
const EDGE_PX = 40;
const PREVIEW_LENGTH = 240;

export function mapMarks(items: readonly ChatItem[]): MapMark[] {
  return items.flatMap((item, index) => {
    if (item.kind !== "user") return [];
    const text = item.text.slice(0, PREVIEW_LENGTH * 2).replace(/\s+/g, " ").trim();
    const title = text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1)}…` : text;
    return [{ index, title: title || (item.images?.length ? "Picture" : "Empty message") }];
  });
}

/** First and last marks whose exchange is on screen; null where a map has no use or no room. */
function onScreen(scroller: HTMLElement, marks: readonly MapMark[]): { first: number; last: number } | null {
  const text = scroller.firstElementChild;
  if (marks.length < 2 || !text || scroller.scrollHeight <= scroller.clientHeight) return null;
  const view = scroller.getBoundingClientRect();
  if (text.getBoundingClientRect().left - view.left < MARGIN_PX) return null;
  /** How many messages start above `limit`. They are in order: no need to measure each. */
  const startedBy = (limit: number) => {
    let low = 0;
    let high = marks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const target = scroller.querySelector(`[data-item-index="${marks[middle]!.index}"]`);
      if (target && target.getBoundingClientRect().top < limit) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const first = Math.max(0, startedBy(view.top + EDGE_PX) - 1);
  return { first, last: Math.max(first, startedBy(view.top + scroller.clientHeight) - 1) };
}

export const ConversationMap = memo(function ConversationMap({
  marks,
  scroller,
  older,
  onJump,
  onLoadOlder,
}: {
  marks: readonly MapMark[];
  scroller: HTMLElement | null;
  /** Messages before the first item that are not loaded; absent when there are none. */
  older?: { remaining: number; loading: boolean };
  onJump: (index: number) => void;
  onLoadOlder: () => void;
}) {
  const [range, setRange] = useState<{ first: number; last: number } | null>(null);
  const [preview, setPreview] = useState<{ of: number | "older"; top: number } | null>(null);
  const [tabStop, setTabStop] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const next = onScreen(scroller, marks);
      setRange((current) => (current?.first === next?.first && current?.last === next?.last ? current : next));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(read);
    };
    read();
    scroller.addEventListener("scroll", schedule, { passive: true });
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(schedule);
      observer.observe(scroller);
      if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    }
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", schedule);
      observer?.disconnect();
    };
  }, [scroller, marks]);

  // More marks than the height holds: the list follows the reader.
  const first = range?.first;
  useEffect(() => {
    const list = listRef.current;
    const mark = first === undefined ? undefined : list?.querySelectorAll<HTMLElement>("[data-map-mark]")[first];
    if (!list || !mark) return;
    const above = mark.offsetTop - list.scrollTop;
    if (above < 0 || above + mark.offsetHeight > list.clientHeight) list.scrollTop = mark.offsetTop - list.clientHeight / 2;
  }, [first]);

  // Other messages, another session perhaps: the mark under the pointer is no longer the same one.
  useEffect(() => setPreview(null), [marks]);
  const show = useCallback((element: HTMLElement, of: number | "older") => {
    setPreview({ of, top: element.offsetTop + element.offsetHeight / 2 - (listRef.current?.scrollTop ?? 0) });
  }, []);
  const hide = useCallback(() => setPreview(null), []);

  if (range === null) return null;

  const hasOlder = older !== undefined && older.remaining > 0;
  const olderText = older?.loading ? "Loading earlier messages…" : `Load earlier messages (${older?.remaining} not loaded)`;
  const stop = tabStop !== null && tabStop < marks.length ? tabStop : range.first;

  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = [...listRef.current!.querySelectorAll<HTMLButtonElement>("button")];
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to === undefined || at < 0) return;
    event.preventDefault();
    buttons[Math.min(buttons.length - 1, Math.max(0, to))]!.focus();
  };

  const button = "group flex h-full w-full items-center pl-2 outline-none";
  const dash = "h-0.5 rounded-full transition-[width,background-color] duration-150 motion-reduce:transition-none group-hover:w-5 group-hover:bg-zinc-700 group-focus-visible:w-5 group-focus-visible:bg-blue-500 dark:group-hover:bg-zinc-200";

  return (
    <nav aria-label="Your messages" data-testid="conversation-map" onMouseLeave={hide} className="absolute left-0 top-1/2 z-0 max-h-[70%] w-8 -translate-y-1/2 flex flex-col">
      <ol ref={listRef} onKeyDown={onKeyDown} onScroll={hide} className="relative flex min-h-0 flex-col overflow-y-auto [scrollbar-width:none]">
        {hasOlder && (
          <li className="h-6 min-h-6 shrink-0">
            <button
              type="button"
              tabIndex={-1}
              aria-label={olderText}
              aria-disabled={older.loading}
              onClick={() => !older.loading && onLoadOlder()}
              onMouseEnter={(event) => show(event.currentTarget, "older")}
              onFocus={(event) => show(event.currentTarget, "older")}
              onBlur={hide}
              className={`${button} text-xs leading-none text-zinc-500 hover:text-zinc-800 focus-visible:text-blue-600 dark:text-zinc-400 dark:hover:text-zinc-100`}
            >
              <span aria-hidden>⋯</span>
            </button>
          </li>
        )}
        {marks.map((mark, at) => {
          const visible = at >= range.first && at <= range.last;
          return (
            <li key={mark.index} className="h-6 min-h-3 shrink">
              <button
                type="button"
                data-map-mark
                tabIndex={at === stop ? 0 : -1}
                aria-label={mark.title}
                aria-current={visible ? "true" : undefined}
                onClick={() => onJump(mark.index)}
                onMouseEnter={(event) => show(event.currentTarget, at)}
                onFocus={(event) => {
                  setTabStop(at);
                  show(event.currentTarget, at);
                }}
                onBlur={() => {
                  setTabStop(null);
                  hide();
                }}
                className={button}
              >
                <span aria-hidden className={`${dash} ${visible ? "w-4 bg-zinc-700 dark:bg-zinc-200" : "w-2.5 bg-zinc-300 dark:bg-zinc-600"}`} />
              </button>
            </li>
          );
        })}
      </ol>
      {preview && (
        <div
          aria-hidden
          data-testid="conversation-map-preview"
          style={{ top: preview.top }}
          className="pointer-events-none absolute left-8 w-72 -translate-y-1/2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
        >
          <span className="line-clamp-4 break-words">{preview.of === "older" ? olderText : marks[preview.of]?.title}</span>
        </div>
      )}
    </nav>
  );
});
