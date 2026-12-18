import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import type { BpmnCanvasHandle } from "./BpmnCanvas";
import { DIAGRAM_ACTION, DIAGRAM_ACTIONS } from "./diagramControls";
import { useDrawioFiles } from "./drawioFiles";
import { useFileText, useNearViewport } from "./diagramFile";
import { EnlargedView } from "./EnlargedView";
import { ViewerErrorBoundary } from "./ViewerErrorBoundary";

const BpmnCanvas = lazy(() => import("./BpmnCanvas"));

type Where = "inline" | "enlarged";

function baseName(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.replace(/\.bpmn$/i, "") || "diagram";
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function BpmnBlock({ path, xml, variant, fallback }: { path: string; xml?: string; variant: "reply" | "viewer"; fallback?: ReactNode }) {
  const { onOpenFile } = useDrawioFiles();
  const blockRef = useRef<HTMLDivElement>(null);
  const near = useNearViewport(blockRef, variant === "reply");
  const read = useFileText(path, xml === undefined, near);
  const text = xml ?? (read.status === "loaded" ? read.content : null);
  const inline = useRef<BpmnCanvasHandle>(null);
  const enlargedFrame = useRef<BpmnCanvasHandle>(null);
  const [enlarged, setEnlarged] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function downloadSvg(where: Where) {
    setDownloadError(null);
    try {
      const frame = where === "inline" ? inline.current : enlargedFrame.current;
      if (!frame) throw new Error("the diagram is not drawn");
      const { svg } = await frame.saveSVG();
      download(`${baseName(path)}.svg`, svg, "image/svg+xml;charset=utf-8");
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : String(error));
    }
  }

  function downloads(where: Where) {
    return (
      <>
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null || failure !== null} onClick={() => void downloadSvg(where)} title="Save the shown diagram as .svg">
          ⤓ download SVG
        </button>
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null} onClick={() => text !== null && download(path.slice(path.lastIndexOf("/") + 1), text, "application/xml;charset=utf-8")} title="Save the original .bpmn file">
          ⤓ download .bpmn
        </button>
      </>
    );
  }

  function canvas(where: Where) {
    if (text === null) return null;
    const normal = where === "enlarged" ? "h-full w-full" : variant === "reply" ? "h-80 w-full" : "min-h-[24rem] w-full flex-1";
    return (
      <ViewerErrorBoundary label="This BPMN diagram">
        <Suspense fallback={<div className="p-4 text-sm text-zinc-500 dark:text-zinc-400">loading BPMN viewer…</div>}>
          <BpmnCanvas
            ref={where === "inline" ? inline : enlargedFrame}
            xml={text}
            onRendered={setFailure}
            className={failure !== null ? "h-0 min-h-0 w-full overflow-hidden" : normal}
          />
        </Suspense>
      </ViewerErrorBoundary>
    );
  }

  if (variant === "reply" && read.status === "failed") {
    return (
      <div ref={blockRef} role="alert" data-testid="bpmn-block-missing" className="my-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        The diagram <code>{path}</code> could not be shown: {read.message}
      </div>
    );
  }

  const frameFallback = fallback ?? <p className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">The diagram <code>{path}</code> could not be drawn.</p>;
  const controls = (
    <div className={`${DIAGRAM_ACTIONS} ${variant === "reply" ? "order-3" : "shrink-0 px-3 py-1.5"}`}>
      <button type="button" className={DIAGRAM_ACTION} disabled={text === null || failure !== null} onClick={() => setEnlarged(true)} aria-label="Show BPMN diagram at full size">
        ⤢ enlarge
      </button>
      {downloads("inline")}
      {variant === "reply" && onOpenFile && (
        <button type="button" className={DIAGRAM_ACTION} onClick={() => onOpenFile(path)} title="Open the file in the file viewer">
          ↗ open
        </button>
      )}
      {downloadError && <span role="alert" className="text-red-600 dark:text-red-400">Could not download SVG: {downloadError}</span>}
    </div>
  );

  return (
    <div
      ref={blockRef}
      data-testid={variant === "reply" ? "bpmn-block-reply" : "bpmn-block-viewer"}
      className={variant === "reply" ? "my-2 flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900" : "flex h-full flex-col"}
    >
      {variant === "viewer" && controls}
      {failure !== null && (
        <div role="alert" data-testid="bpmn-failure" className="border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          The diagram <code>{path}</code> could not be drawn: {failure}
        </div>
      )}
      {text === null || !near ? (
        <div className="h-80 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/60" data-testid="bpmn-block-loading" aria-label={`Loading ${path}`} />
      ) : (
        <>
          {canvas("inline")}
          {failure !== null && <div className="min-h-0 flex-1 overflow-auto">{frameFallback}</div>}
        </>
      )}
      {variant === "reply" && controls}
      <EnlargedView
        label={path}
        testId="bpmn-enlarged"
        open={enlarged}
        onClose={() => setEnlarged(false)}
        anchorRef={blockRef}
        actions={<>{downloads("enlarged")}{downloadError && <span role="alert" className="text-red-600 dark:text-red-400">{downloadError}</span>}</>}
      >
        {text !== null && <div style={{ width: "90vw", height: "75vh" }}>{canvas("enlarged")}</div>}
      </EnlargedView>
    </div>
  );
}
