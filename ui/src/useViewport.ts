import { useEffect, useState } from "react";

const PHONE = "(max-width: 767px)";
const COARSE = "(pointer: coarse)";

export interface Viewport {
  /** Narrow enough for one surface at a time. Below Tailwind's `md`, which the layout classes use. */
  phone: boolean;
  /** The main pointer is a finger: no hover, and an on-screen keyboard whose Enter starts a line. */
  coarse: boolean;
}

function read(): Viewport {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return { phone: false, coarse: false };
  return { phone: window.matchMedia(PHONE).matches, coarse: window.matchMedia(COARSE).matches };
}

/**
 * The one answer to "is this a phone-width screen" and "is it touched".
 *
 * Two separate facts: a narrow window on a computer is phone-width and still has a keyboard, so the
 * width chooses the layout and the pointer chooses what Enter does.
 */
export function useViewport(): Viewport {
  const [viewport, setViewport] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const update = () =>
      setViewport((current) => {
        const next = read();
        return next.phone === current.phone && next.coarse === current.coarse ? current : next;
      });
    const queries = [window.matchMedia(PHONE), window.matchMedia(COARSE)];
    update();
    for (const query of queries) query.addEventListener?.("change", update);
    // Some engines report a resize before the query's own change event.
    window.addEventListener("resize", update);
    return () => {
      for (const query of queries) query.removeEventListener?.("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return viewport;
}
