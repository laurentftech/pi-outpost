/**
 * One-colour stroke icons for the phone layout, in the colour of the text around them.
 * Decoration only: the control that holds one carries the name.
 */
const PATHS = {
  chat: "M4 5h16v11H9l-5 4z",
  files: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  sessions: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  plan: "m4 7 2 2 3-3M4 15l2 2 3-3M12 8h8M12 16h8",
  terminal: "m5 8 4 4-4 4M12 16h7",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  back: "m15 5-7 7 7 7",
  down: "m6 9 6 6 6-6",
  next: "m9 6 6 6-6 6",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6",
  close: "M6 6l12 12M18 6 6 18",
  add: "M12 5v14M5 12h14",
  tree: "M4 9h10a5 5 0 0 1 0 10H9M8 5 4 9l4 4",
  outcome: "M6 21V4h12l-3 4 3 4H6",
  export: "M12 4v11m-5-5 5 5 5-5M5 20h14",
  filter: "M4 6h16M7 12h10M10 18h4",
  theme: "M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18",
  commits: "M12 3v5M12 16v5M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  analysis: "M4 20h16M7 16v-5M12 16V5M17 16V9",
  edit: "M4 20l1-4.5L16.3 4.2a2.1 2.1 0 0 1 3 3L8.5 19z",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "h-[22px] w-[22px]" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`block shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}
