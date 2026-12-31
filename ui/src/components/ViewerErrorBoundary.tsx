import { Component, type ErrorInfo, type ReactNode } from "react";

/** What Chromium, Firefox and Safari say of a part of the application they could not fetch. */
const NOT_LOADED = /dynamically imported module|importing a module script failed/i;

/**
 * Keeps a failing viewer inside its own pane.
 *
 * Without this, an exception thrown while rendering — or in an effect cleanup —
 * unmounts the entire application: the user loses the conversation and sees a
 * blank page, with nothing naming what broke. A viewer is the least trusted part
 * of the UI (it renders whatever bytes a workspace file happens to contain), so
 * it is the one place that must fail locally.
 */
export class ViewerErrorBoundary extends Component<
  { children: ReactNode; label?: string; /** Shown when the viewer could not be loaded: what it would have drawn, plainly. */ unloaded?: ReactNode },
  { failed: false | "crashed" | "not-loaded" }
> {
  state: { failed: false | "crashed" | "not-loaded" } = { failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: error instanceof Error && NOT_LOADED.test(error.message) ? ("not-loaded" as const) : ("crashed" as const) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[pi-outpost] viewer crashed:", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    // An update replaces the parts a page left open has not fetched yet: only a reload gets the new ones.
    if (this.state.failed === "not-loaded")
      return (
        <>
          <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            <span className="min-w-0 flex-1">
              {this.props.label ?? "This file"} could not be displayed: a part of the page could not be loaded. If Pi Outpost was updated while this page was open, reload it.
            </span>
            <button type="button" onClick={() => window.location.reload()} className="shrink-0 rounded border border-amber-400 px-2 py-0.5 text-xs hover:bg-amber-100 dark:border-amber-800 dark:hover:bg-amber-950/60">
              Reload the page
            </button>
          </div>
          {this.props.unloaded}
        </>
      );
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="max-w-md text-center text-sm text-zinc-600 dark:text-zinc-400">
          {this.props.label ?? "This file"} could not be displayed. Close and reopen it to try again.
        </p>
      </div>
    );
  }
}
