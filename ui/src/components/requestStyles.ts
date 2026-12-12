/**
 * What every panel through which the agent waits for the user looks like: amber, as the project menu
 * already marks "waiting for you", so a request is not taken for one more reply. Solid colours, for
 * a contrast that does not depend on what is behind.
 */
export const REQUEST_SURFACE = "border-amber-400 bg-amber-50 dark:border-amber-700 dark:bg-[#261c0e]";
/** The same for what runs with no sandbox at all. */
export const DANGER_SURFACE = "border-red-400 bg-red-50 dark:border-red-800 dark:bg-[#2b1414]";

export const requestButton =
  "rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800";
export const requestPrimaryButton =
  "rounded-md bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white";
