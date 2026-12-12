import type { ExtensionDisplay, ExtensionUIRequest } from "@pi-outpost/shared";

type StatusRequest = Extract<ExtensionUIRequest, { method: "setStatus" }>;
type WidgetRequest = Extract<ExtensionUIRequest, { method: "setWidget" }>;
type TitleRequest = Extract<ExtensionUIRequest, { method: "setTitle" }>;

/**
 * What a session's extensions are showing: statuses, widgets and the page title.
 *
 * An extension says each of these once, when it changes. A page that loads later, or a
 * snapshot that resets the ones already open, would otherwise show none of them until the
 * extension happened to speak again, so the snapshot carries what is held here.
 */
export class HeldExtensionDisplay {
  private readonly statuses = new Map<string, StatusRequest>();
  private readonly widgets = new Map<string, WidgetRequest>();
  private title: TitleRequest | undefined;
  /** What was held when the runtime began replacing its session: the old session's. */
  private outgoing: Set<ExtensionUIRequest> | undefined;

  record(request: ExtensionUIRequest): void {
    switch (request.method) {
      case "setStatus":
        if (request.statusText === undefined) this.statuses.delete(request.statusKey);
        else this.statuses.set(request.statusKey, request);
        break;
      case "setWidget":
        if (request.widgetLines === undefined) this.widgets.delete(request.widgetKey);
        else this.widgets.set(request.widgetKey, request);
        break;
      case "setTitle":
        this.title = request;
        break;
      default:
        break;
    }
  }

  /** The session these belonged to is gone, and the next one has shown nothing yet. */
  clear(): void {
    this.statuses.clear();
    this.widgets.clear();
    this.title = undefined;
    this.outgoing = undefined;
  }

  /**
   * A replacement was asked for and may still be refused. A child process only says it
   * happened once its new session has already spoken, so what is held now is marked rather
   * than dropped: see `replacementDone`.
   */
  replacementStarted(): void {
    this.outgoing = new Set([...this.statuses.values(), ...this.widgets.values(), ...(this.title ? [this.title] : [])]);
  }

  /** The replacement happened: forget what the old session showed, keep what the new one has said since. */
  replacementDone(): void {
    const outgoing = this.outgoing;
    this.outgoing = undefined;
    if (!outgoing) return;
    for (const [key, request] of this.statuses) if (outgoing.has(request)) this.statuses.delete(key);
    for (const [key, request] of this.widgets) if (outgoing.has(request)) this.widgets.delete(key);
    if (this.title && outgoing.has(this.title)) this.title = undefined;
  }

  /** Undefined when nothing is shown, so a snapshot says nothing about it. */
  view(): ExtensionDisplay | undefined {
    if (this.statuses.size === 0 && this.widgets.size === 0 && this.title === undefined) return undefined;
    return {
      statuses: [...this.statuses.values()].map(({ statusKey, statusText = "" }) => ({ key: statusKey, text: statusText })),
      widgets: [...this.widgets.values()].map(({ widgetKey, widgetLines = [], widgetPlacement }) => ({
        key: widgetKey,
        lines: widgetLines,
        placement: widgetPlacement ?? "aboveEditor",
      })),
      ...(this.title ? { title: this.title.title } : {}),
    };
  }
}
