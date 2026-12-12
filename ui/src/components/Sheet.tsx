/**
 * Started from the Sheet of hhaswan's pi-outpost-redesign (MIT): its modal, titled panel with a
 * 44 px bar, a focus trap and the focus given back. Stacking, Escape and the back gesture are
 * `phoneLayers`, and it is placed in the shell rather than in a portal, so it follows the shell
 * above an on-screen keyboard.
 */
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { usePhoneLayer } from "../phoneLayers";
import { actingControl } from "../pressedControl";
import { Icon } from "./Icon";

const FOCUSABLE = "a[href],button:not([disabled]),input:not([disabled]):not([type='hidden']),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex='-1'])";

export const BAR_BUTTON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

/** One line of a sheet: an action, or an entry that opens another page. */
export const SHEET_ROW = "phone-row flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left text-base hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800";
/** The action beside a page's title. */
export const SHEET_LINK = "phone-row flex shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-emerald-700 hover:bg-zinc-100 disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-zinc-800";

interface SheetProps {
  title: string;
  onClose: () => void;
  /** Cover the screen rather than rise from its bottom edge. */
  full?: boolean;
  onBack?: () => void;
  backLabel?: string;
  children: ReactNode;
}

/** A panel over the phone layout. Mounted means open. */
export function Sheet({ title, onClose, full = false, onBack, backLabel = "Back", children }: SheetProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  usePhoneLayer(true, onClose);

  // The control that opened it, read before a field of the sheet takes the focus.
  const opener = useRef<HTMLElement | null>(null);
  opener.current ??= actingControl();

  useEffect(() => {
    const sheet = panel.current;
    // Opened from a sheet it replaces: that one has just given the focus back to its own opener.
    if (!opener.current?.isConnected && !sheet?.contains(document.activeElement)) opener.current = document.activeElement as HTMLElement | null;
    if (!sheet?.contains(document.activeElement)) sheet?.focus({ preventScroll: true });
    return () => {
      // Only a focus that went with the sheet: an action may have put it elsewhere.
      const active = document.activeElement;
      if ((!active || active === document.body || sheet?.contains(active)) && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);

  function trapTab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !panel.current) return;
    const focusable = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <div className="absolute inset-0 z-40">
      {!full && <div aria-hidden="true" data-testid="sheet-backdrop" onClick={onClose} className="absolute inset-0 bg-black/45" />}
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapTab}
        className={`absolute inset-x-0 bottom-0 flex flex-col bg-white pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] outline-none dark:bg-zinc-900 ${
          full ? "top-0 pt-[env(safe-area-inset-top)]" : "max-h-[85%] rounded-t-2xl shadow-2xl"
        }`}
      >
        <div className="flex min-h-[52px] shrink-0 items-center border-b border-zinc-200 px-1 dark:border-zinc-800">
          {onBack && (
            <button type="button" onClick={onBack} aria-label={backLabel} className={BAR_BUTTON}>
              <Icon name="back" />
            </button>
          )}
          <h2 id={titleId} className={`min-w-0 flex-1 truncate text-base font-semibold ${onBack ? "" : "pl-3"}`}>
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label={`Close ${title}`} className={BAR_BUTTON}>
            <Icon name="close" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}
