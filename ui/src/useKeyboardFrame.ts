import { useEffect, useState } from "react";

/** The part of the page an on-screen keyboard leaves visible, in the layout viewport's pixels. */
export interface KeyboardFrame {
  top: number;
  height: number;
}

/** Browser bars also move the visual viewport by some pixels; a keyboard takes far more. */
const KEYBOARD_MIN_PX = 120;

/**
 * Android resizes the page itself (`interactive-widget=resizes-content`), which leaves nothing to
 * do: null. iOS shrinks and pans only the visual viewport, so a composer at the bottom of the page
 * would be under the keyboard: the visible part is returned, for the shell to take. A page zoomed
 * with two fingers has a small visual viewport too, and no keyboard: null.
 */
export function keyboardFrame(view: Pick<Window, "innerHeight" | "visualViewport">): KeyboardFrame | null {
  const visual = view.visualViewport;
  if (!visual || Math.abs(visual.scale - 1) > 0.01) return null;
  if (view.innerHeight - visual.height < KEYBOARD_MIN_PX) return null;
  return { top: Math.round(visual.offsetTop), height: Math.round(visual.height) };
}

/** `keyboardFrame`, kept current while `enabled`. */
export function useKeyboardFrame(enabled: boolean): KeyboardFrame | null {
  const [frame, setFrame] = useState<KeyboardFrame | null>(null);
  useEffect(() => {
    const visual = window.visualViewport;
    if (!enabled || !visual) {
      setFrame(null);
      return;
    }
    const update = () => {
      const next = keyboardFrame(window);
      // iOS pans the page to bring the field into view, which takes the header away. The shell has
      // shrunk to what is visible, so the field is in view without it: put the page back.
      if (next && next.top > 0) window.scrollTo(0, 0);
      setFrame((current) => (next?.top === current?.top && next?.height === current?.height ? current : next));
    };
    update();
    visual.addEventListener("resize", update);
    visual.addEventListener("scroll", update);
    return () => {
      visual.removeEventListener("resize", update);
      visual.removeEventListener("scroll", update);
    };
  }, [enabled]);
  return frame;
}
