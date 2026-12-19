/**
 * A `.bpmn` diagram with the controls every diagram here has, in a reply or in the file viewer.
 *
 * Touch-up is the draw.io one (`touchUp`): the same bar, saving, Escape and refusals, offered in
 * the same places. Only the editor differs: a BPMN one adds steps and changes their type, and has
 * no wire style, as BPMN has none to choose.
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import type { BpmnCanvasHandle } from "./BpmnCanvas";
import type { BpmnEditorHandle } from "./BpmnEditor";
import { DIAGRAM_ACTION, DIAGRAM_ACTIONS } from "./diagramControls";
import { useDrawioFiles } from "./drawioFiles";
import { useFileText, useNearViewport } from "./diagramFile";
import { EnlargedView } from "./EnlargedView";
import { useTouchUp, type Where } from "./touchUp";
import { ViewerErrorBoundary } from "./ViewerErrorBoundary";

const BpmnCanvas = lazy(() => import("./BpmnCanvas"));
// Apart from the viewer: most diagrams are only read
const BpmnEditor = lazy(() => import("./BpmnEditor"));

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

export function BpmnBlock({ path, xml, variant, step, fallback, draft = false, onTouchUpDirtyChange }: {
  path: string;
  xml?: string;
  variant: "reply" | "viewer";
  /** The step a link led to. A new object each time one is followed, as the same step can be asked for again. */
  step?: { id: string };
  fallback?: ReactNode;
  /** `xml` is an unsaved draft beside its editor, not the file: nothing to touch up. */
  draft?: boolean;
  /** Unsaved touch-ups exist, so the holder can ask before leaving them. */
  onTouchUpDirtyChange?: (dirty: boolean) => void;
}) {
  const { onOpenFile } = useDrawioFiles();
  const blockRef = useRef<HTMLDivElement>(null);
  const near = useNearViewport(blockRef, variant === "reply");
  const read = useFileText(path, xml === undefined, near);
  const text = xml ?? (read.status === "loaded" ? read.content : null);
  const inline = useRef<BpmnCanvasHandle>(null);
  const enlargedFrame = useRef<BpmnCanvasHandle>(null);
  const inlineEditor = useRef<BpmnEditorHandle>(null);
  const enlargedEditor = useRef<BpmnEditorHandle>(null);
  // A file just created: nothing to draw, and a touch-up starts its first diagram
  // Read as UTF-8 with characters lost: saving would lose them in the file too
  const misread = text?.includes("\uFFFD") ?? false;
  const blank = text !== null && text.trim() === "";
  const [failure, setFailure] = useState<string | null>(null);
  const [unread, setUnread] = useState<string[]>([]);
  // The step being read: the one a link led to, until the reader chooses another
  const [inspected, setInspected] = useState(step?.id);
  useEffect(() => setInspected(step?.id), [step]);
  const [stepMissing, setStepMissing] = useState(false);
  const linkBroken = stepMissing && step !== undefined && inspected === step.id;
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const editors = { inline: inlineEditor, enlarged: enlargedEditor };
  const touchUp = useTouchUp<BpmnEditorHandle>({
    format: "bpmn",
    path,
    text,
    failed: failure !== null,
    offered: !draft && !misread,
    editors,
    async contentToSave(editor) {
      const { xml: saved, lost } = await editor.save();
      touchUp.setNotice(lost ? "The file was written out anew: its comments, or parts the editor does not read, could not be kept." : null);
      return saved;
    },
    words: {
      start: "Add, move, connect and change shapes here",
      status: "touching up — take shapes from the palette, double-click a label",
      removeBends: "Remove the bends of the selected arrows — or of every arrow when none is selected — and route them again. Drag a bend back into line to remove just that one.",
    },
    cancelGesture: (editor) => editor.cancelGesture(),
    onDirtyChange: onTouchUpDirtyChange,
  });
  const { touching, enlarged, setEnlarged, closeEnlarged } = touchUp;

  async function downloadSvg(where: Where) {
    setDownloadError(null);
    try {
      const frame = touching === where ? editors[where].current : where === "inline" ? inline.current : enlargedFrame.current;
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
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null || failure !== null || (blank && touching !== where)} onClick={() => void downloadSvg(where)} title="Save the shown diagram as .svg">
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
    const className = failure !== null ? "h-0 min-h-0 w-full overflow-hidden" : normal;
    if (blank && touching !== where) {
      return <p className={`${normal} p-4 text-sm text-zinc-500 dark:text-zinc-400`} data-testid="bpmn-blank">This file holds no diagram yet. {variant === "viewer" && !draft && "Choose ✎ touch up to draw one."}</p>;
    }
    return (
      <ViewerErrorBoundary label="This BPMN diagram">
        <Suspense fallback={<div className="p-4 text-sm text-zinc-500 dark:text-zinc-400">loading BPMN viewer…</div>}>
          {touching === where ? (
            <BpmnEditor ref={editors[where]} xml={touchUp.textFor(where)!} step={inspected} onStep={setStepMissing} onRendered={setFailure} onWarnings={setUnread} onChange={touchUp.setState} className={className} />
          ) : (
            <BpmnCanvas ref={where === "inline" ? inline : enlargedFrame} xml={text} step={inspected} onInspect={setInspected} onStep={setStepMissing} onRendered={setFailure} onWarnings={setUnread} className={className} />
          )}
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

  function messages(where: Where) {
    return (
      <>
        {touchUp.messages(where)}
        {downloadError && <span role="alert" className="text-red-600 dark:text-red-400">Could not download SVG: {downloadError}</span>}
      </>
    );
  }

  const frameFallback = fallback ?? <p className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">The diagram <code>{path}</code> could not be drawn.</p>;
  const controls = (
    <div className={`${DIAGRAM_ACTIONS} ${variant === "reply" ? "order-3" : "shrink-0 px-3 py-1.5"}`}>
      {touching !== "inline" && (
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null || failure !== null || touching !== null} onClick={() => setEnlarged(true)} aria-label="Show BPMN diagram at full size">
          ⤢ enlarge
        </button>
      )}
      {touching !== "inline" && downloads("inline")}
      {variant === "reply" && onOpenFile && (
        <button type="button" className={DIAGRAM_ACTION} onClick={() => onOpenFile(path)} title="Open the file in the file viewer">
          ↗ open
        </button>
      )}
      {variant === "viewer" && touchUp.controls("inline")}
      {messages("inline")}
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
      {failure === null && (unread.length > 0 || misread || linkBroken) && (
        <div role="status" data-testid="bpmn-unread" className="border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          {linkBroken && <p>The link leads to a step, <code>{step?.id}</code>, that this diagram no longer has.</p>}
          {misread && <p>Some characters of this file are not UTF-8, so it cannot be touched up. Save it as UTF-8 first.</p>}
          {unread.length > 0 && <p title={unread.join("\n")}>Drawn without what could not be read: {unread.slice(0, 3).join("; ")}{unread.length > 3 && ` and ${unread.length - 3} more`}</p>}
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
        onClose={closeEnlarged}
        anchorRef={blockRef}
        actions={<>{downloads("enlarged")}{touchUp.controls("enlarged")}{messages("enlarged")}</>}
      >
        {text !== null && <div style={{ width: "90vw", height: "75vh" }}>{canvas("enlarged")}</div>}
      </EnlargedView>
    </div>
  );
}
