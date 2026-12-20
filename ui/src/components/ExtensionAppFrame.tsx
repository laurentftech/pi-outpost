/** An extension's interactive page, drawn in the card of the tool call that named it. */
import { useEffect, useRef, useState } from "react";
import { RawBody } from "../presentations/builtin";
import type { ToolItem } from "../presentations/types";
import { useThemeContext } from "../theme/ThemeContext";
import { EXTENSION_APP_SANDBOX, ExtensionAppBridge, extensionAppPage } from "../util/extensionAppBridge";
import { useExtensionApps } from "./ExtensionAppContext";

const MIN_HEIGHT = 60;
const MAX_HEIGHT = 900;

export function ExtensionAppFrame({ item }: { item: ToolItem }) {
  const access = useExtensionApps();
  const theme = useThemeContext();
  const holder = useRef<HTMLDivElement>(null);
  const bridge = useRef<ExtensionAppBridge | null>(null);
  const [page, setPage] = useState<{ html: string } | { error: string } | null>(null);
  const [height, setHeight] = useState(240);
  const id = item.app?.id ?? "";
  // Read when the page opens; a re-render of the conversation must not restart it.
  const latest = useRef({ item, theme, access });
  latest.current = { item, theme, access };

  useEffect(() => {
    if (access === null) return;
    let current = true;
    setPage(null);
    access.open(id).then(
      (html) => { if (current) setPage({ html: extensionAppPage(html) }); },
      (error: unknown) => { if (current) setPage({ error: error instanceof Error ? error.message : String(error) }); },
    );
    return () => { current = false; };
  }, [access, id]);

  const html = page !== null && "html" in page ? page.html : null;
  useEffect(() => {
    const place = holder.current;
    if (html === null || place === null || access === null) return;
    // Made here, its page set before it is inserted, so that it loads exactly once: a frame
    // inserted empty loads a blank page first in some browsers.
    const element = document.createElement("iframe");
    const { item: shown, theme: startTheme } = latest.current;
    const opened = new ExtensionAppBridge(
      // "*": a sandboxed page has no origin to name. It is this frame's window, and nothing secret is sent.
      (message) => element.contentWindow?.postMessage(message, "*"),
      {
        theme: startTheme,
        input: typeof shown.args === "object" && shown.args !== null ? (shown.args as Record<string, unknown>) : {},
        output: shown.output,
        data: shown.app?.data ?? {},
        call: (name, args) => access.call(id, shown.toolCallId, name, args),
        draft: (text) => latest.current.access?.draft(text),
        // A folded card's page measures nothing: its height is for when it is shown.
        resize: (wanted) => wanted > 0 && setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(wanted)))),
      },
    );
    bridge.current = opened;
    const onMessage = (event: MessageEvent) => {
      if (event.source === element.contentWindow) void opened.receive(event.data);
    };
    // The page was written once. A second load is the frame gone somewhere else, which must
    // not inherit the line to the extension.
    let loads = 0;
    const onLoad = () => {
      loads += 1;
      if (loads === 1) return;
      opened.close();
      setPage({ error: "The page left its frame and was closed" });
    };
    window.addEventListener("message", onMessage);
    element.addEventListener("load", onLoad);
    element.title = `${shown.toolName} — interactive view`;
    element.dataset.testid = "extension-app";
    element.setAttribute("sandbox", EXTENSION_APP_SANDBOX);
    element.referrerPolicy = "no-referrer";
    element.className = "block h-full w-full border-0";
    element.srcdoc = html;
    place.append(element);
    const stop = access.onData(id, shown.toolCallId, (data) => opened.push(data));
    return () => {
      opened.close();
      bridge.current = null;
      stop();
      window.removeEventListener("message", onMessage);
      element.remove();
    };
  }, [html, access, id]);

  useEffect(() => bridge.current?.setTheme(theme), [theme]);

  if (access === null) return <RawBody item={item} />;
  if (page === null) return <p className="text-xs text-zinc-500 dark:text-zinc-400">Loading…</p>;
  if ("error" in page) {
    return (
      <div data-testid="extension-app-error">
        <p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400">The interactive view is not available: {page.error}</p>
        <RawBody item={item} />
      </div>
    );
  }
  return <div ref={holder} style={{ height }} />;
}
