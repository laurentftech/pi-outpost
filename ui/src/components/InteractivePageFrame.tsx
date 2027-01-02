/** An interactive page the agent drew (`present_page`), in the card of its call. */
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useThemeContext } from "../theme/ThemeContext";
import { save } from "../util/download";
import { withFormulas } from "../util/pageFormulas";
import { d3Url, framedPage, PAGE_FRAME_SANDBOX, PAGE_MESSAGE, pageDocument, usesD3 } from "../util/interactivePage";
import { DIAGRAM_ACTION, DIAGRAM_ACTIONS } from "./diagramControls";
import { DrawioFilesContext } from "./drawioFiles";
import { EnlargedView } from "./EnlargedView";
import { useExtensionApps } from "./ExtensionAppContext";

const MIN_HEIGHT = 60;
const MAX_HEIGHT = 900;
/** A page's script writes its error: as much as a reader needs of it. */
const MAX_ERROR_CHARS = 300;

interface FrameProps {
  title: string;
  html: string;
  testId: string;
  onHeight?: (height: number) => void;
  onError?: (message: string) => void;
  onEscape?: () => void;
}

function Frame({ title, html, testId, onHeight, onError, onEscape }: FrameProps) {
  const theme = useThemeContext();
  const { serverUrl } = useContext(DrawioFilesContext);
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef({ theme, onHeight, onError, onEscape });
  latest.current = { theme, onHeight, onError, onEscape };
  // The theme it starts in. A later one is told to it: drawing the page again would lose what the reader did in it.
  const document = useMemo(() => framedPage({ title, html, theme: latest.current.theme }, usesD3(html) ? d3Url(serverUrl) : undefined), [title, html, serverUrl]);

  // The page's own window, in the outer frame that holds it: readable from any origin, but only once
  // it is there. Asked for earlier, the index throws rather than being undefined.
  const page = (): Window | undefined => {
    const outer = frame.current?.contentWindow;
    return outer && outer.length > 0 ? (outer[0] as Window) : undefined;
  };
  const sayTheme = () => page()?.postMessage({ type: PAGE_MESSAGE.THEME, theme: latest.current.theme }, "*");

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source === null || event.source !== page()) return;
      const data = event.data as { type?: unknown; height?: unknown; message?: unknown } | null;
      if (typeof data !== "object" || data === null) return;
      if (data.type === PAGE_MESSAGE.HEIGHT && typeof data.height === "number" && Number.isFinite(data.height)) latest.current.onHeight?.(data.height);
      else if (data.type === PAGE_MESSAGE.ERROR && typeof data.message === "string") latest.current.onError?.(data.message.slice(0, MAX_ERROR_CHARS));
      else if (data.type === PAGE_MESSAGE.ESCAPE) latest.current.onEscape?.();
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => void sayTheme(), [theme]);

  return (
    <iframe
      ref={frame}
      title={title}
      data-testid={testId}
      sandbox={PAGE_FRAME_SANDBOX}
      referrerPolicy="no-referrer"
      srcDoc={document}
      // The theme may have changed while it loaded.
      onLoad={sayTheme}
      className="block h-full w-full border-0"
    />
  );
}

export function InteractivePageCard({ title, html: written }: { title: string; html: string }) {
  // What is drawn and kept; the source shown is the page as the agent wrote it.
  const html = useMemo(() => withFormulas(written), [written]);
  const theme = useThemeContext();
  const { serverUrl } = useContext(DrawioFilesContext);
  const draft = useExtensionApps()?.draft;
  const block = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(240);
  const [error, setError] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const [source, setSource] = useState(false);
  const [notSaved, setNotSaved] = useState(false);

  async function download() {
    setNotSaved(false);
    try {
      let d3: { source: string } | undefined;
      if (usesD3(html)) {
        const response = await fetch(d3Url(serverUrl));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        d3 = { source: await response.text() };
      }
      const name = title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80) || "page";
      save(new Blob([pageDocument({ title, html, theme }, d3)], { type: "text/html" }), `${name}.html`);
    } catch {
      setNotSaved(true);
    }
  }

  return (
    <div ref={block} data-testid="interactive-page-card">
      <p className="mb-2 font-medium text-zinc-800 dark:text-zinc-200">{title}</p>
      <div className="overflow-hidden rounded border border-zinc-200 dark:border-zinc-800" style={{ height }}>
        <Frame title={title} html={html} testId="interactive-page" onHeight={(wanted) => setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, wanted)) + 2)} onError={(message) => setError((first) => first ?? message)} />
      </div>
      {error !== null && (
        <p role="status" data-testid="interactive-page-error" className="mt-2 text-xs text-amber-800 dark:text-amber-300">
          The page met an error, and may not work as meant: {error}{" "}
          {draft && (
            <button type="button" className="underline" onClick={() => draft(`The interactive page "${title}" met this error: ${error}\nPlease correct it.`)}>
              ask the agent to correct it
            </button>
          )}
        </p>
      )}
      <div className={`${DIAGRAM_ACTIONS} mt-2`}>
        <button type="button" className={DIAGRAM_ACTION} onClick={() => setEnlarged(true)}>⤢ enlarge</button>
        <button type="button" className={DIAGRAM_ACTION} onClick={() => void download()}>⤓ download .html</button>
        <button type="button" className={DIAGRAM_ACTION} aria-expanded={source} onClick={() => setSource(!source)}>{source ? "hide source" : "source"}</button>
        {notSaved && <span role="alert" className="text-red-700 dark:text-red-300">The page could not be saved: the server did not answer.</span>}
      </div>
      {source && <pre className="mt-2 max-h-96 overflow-auto rounded bg-zinc-100 p-2 text-xs dark:bg-zinc-900"><code>{written}</code></pre>}
      <EnlargedView label={title} testId="interactive-page-enlarged" open={enlarged} onClose={() => setEnlarged(false)} anchorRef={block}>
        <div style={{ width: "90vw", height: "75vh" }}>
          <Frame title={title} html={html} testId="interactive-page-large" onEscape={() => setEnlarged(false)} />
        </div>
      </EnlargedView>
    </div>
  );
}
