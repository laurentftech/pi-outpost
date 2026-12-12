import { useEffect } from "react";

/** Fields that open an on-screen keyboard. */
const TYPED = "textarea, [contenteditable='true'], input:not([type='checkbox'], [type='radio'], [type='range'], [type='button'], [type='submit'], [type='file'], [type='color'])";

/**
 * Whether a finger moving up or down from `path` has a list to scroll. One already at its end still
 * counts: `overscroll-behavior: contain` keeps the rest of the gesture from the page, and the finger
 * may come back.
 */
export function scrollsVertically(path: readonly EventTarget[]): boolean {
  return path.some((node) => {
    if (!(node instanceof HTMLElement) || node === document.body || node === document.documentElement) return false;
    return node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY);
  });
}

/** Text being selected: the finger moves a handle, not the page. */
function selecting(target: EventTarget | undefined): boolean {
  if (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.matches(TYPED))) return target.selectionStart !== target.selectionEnd;
  return false;
}

/**
 * Keeps the page itself still under the phone layout, whose shell never scrolls. With its keyboard
 * open, iOS moves the visible area over the page in two ways no style prevents, and the header
 * leaves with it:
 *
 * - a finger dragging where nothing scrolls pans it: such a drag is refused;
 * - a field taking the focus is brought into view, although the shell is about to shrink above the
 *   keyboard: for the instant iOS looks, the field says it is above the page, where there is
 *   nothing left to scroll. The approach is React Aria's.
 */
export function usePageStill(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let startX = 0;
    let startY = 0;
    const onTouchStart = (event: TouchEvent) => {
      startX = event.touches[0]?.clientX ?? 0;
      startY = event.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      // Two fingers zoom, and a zoomed page must be moved to be read.
      if (event.touches.length !== 1 || !event.cancelable || (window.visualViewport?.scale ?? 1) > 1.01) return;
      const { clientX, clientY } = event.touches[0];
      if (Math.abs(clientX - startX) > Math.abs(clientY - startY)) return;
      const path = event.composedPath();
      if (selecting(path[0]) || scrollsVertically(path)) return;
      event.preventDefault();
    };
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });

    const ios = typeof CSS !== "undefined" && CSS.supports?.("-webkit-touch-callout", "none");
    const onFocus = (event: FocusEvent) => {
      const field = event.composedPath()[0];
      if (!(field instanceof HTMLElement) || !field.matches(TYPED)) return;
      const { transform } = field.style;
      field.style.transform = "translateY(-2000px)";
      requestAnimationFrame(() => {
        field.style.transform = transform;
      });
    };
    if (ios) document.addEventListener("focus", onFocus, true);
    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("focus", onFocus, true);
    };
  }, [enabled]);
}

/** Once the shell has made room for the keyboard, the field inside a list may be below its edge. A message
 *  being edited comes with its buttons. */
export function useFieldInView(height: number | undefined) {
  useEffect(() => {
    if (height === undefined) return;
    const field = document.activeElement;
    if (field instanceof HTMLElement && field.matches(TYPED)) (field.closest("[data-prompt-editor]") ?? field).scrollIntoView?.({ block: "nearest" });
  }, [height]);
}
