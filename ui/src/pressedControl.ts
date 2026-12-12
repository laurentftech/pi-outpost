import { useEffect } from "react";

const CONTROL = "button, a[href], summary, [role='button'], [role='treeitem']";

let pressed: HTMLElement | null = null;

/**
 * Remember the control last pressed, while `enabled`. Safari gives no focus to a button that is
 * tapped, so the focused element does not say what opened a surface there.
 */
export function usePressedControl(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onPress = (event: Event) => {
      const target = event.composedPath()[0];
      pressed = target instanceof Element ? target.closest<HTMLElement>(CONTROL) : null;
    };
    // From the keyboard, the focus says it.
    const onKey = () => (pressed = null);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      pressed = null;
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [enabled]);
}

/** What the user has just acted on: the control pressed, or the one with the focus. */
export function actingControl(): HTMLElement | null {
  if (pressed?.isConnected) return pressed;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/** Give the focus back to `control`, unless something else has taken it since. */
export function returnFocus(control: HTMLElement | null): void {
  const active = document.activeElement;
  if ((!active || active === document.body) && control?.isConnected) control.focus({ preventScroll: true });
}
