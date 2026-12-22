/**
 * A `.drawio` diagram with the controls every diagram here has.
 *
 * Drawn in two places: in a reply that references the file as a picture, and in the file
 * viewer's rendered mode. Both get the controls Mermaid and the structured-exchange view
 * have, in the same place and look (`diagramControls`): enlarge, download SVG, and here
 * also the `.drawio` file itself. A reply's block reads the file on its own and follows
 * it; the viewer's is handed the text it already holds.
 *
 * Touch-up — moving boxes, re-attaching wires, fixing labels — is offered in the file
 * viewer and at full size, not in a reply's small block, where a wire's end is too small
 * to aim at. It saves the page shown back into the file it started from, through the
 * server's modification-time guard: a file that moved meanwhile is refused, not
 * overwritten. Anything beyond a touch-up is draw.io desktop's.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFileText, useNearViewport } from "./diagramFile";
import { DrawioFrame, type DrawioFrameHandle, type DrawioTouchUpState, type DrawioWireStyle } from "./DrawioFrame";
import { DIAGRAM_ACTION, DIAGRAM_ACTIONS } from "./diagramControls";
import { EnlargedView } from "./EnlargedView";
import { useDrawioFiles } from "./drawioFiles";
import { useTouchUp, type Where } from "./touchUp";
import { spliceDrawioPage } from "../util/drawioSplice";
import { drawioPageIndex } from "../util/drawioPages";

/** The file's name without its folder or extension, for downloads. */
function baseName(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.replace(/\.(drawio|dio)$/i, "") || "diagram";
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

/** The SVG's file name: the diagram's, then the page's when it has one. */
export function svgFileName(path: string, pageName: string | null): string {
  const page = pageName?.trim().replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  return `${baseName(path)}${page ? `-${page}` : ""}.svg`;
}

export function DrawioBlock({
  path,
  xml,
  variant,
  fallback,
  onTouchUpDirtyChange,
  page,
  startTouchUp = false,
  onEscape: leaveOnEscape,
}: {
  /** Workspace-relative. */
  path: string;
  /** The text, when the holder has it (the file viewer); a reply's block reads the file. */
  xml?: string;
  variant: "reply" | "viewer";
  /** Shown under the failure when the viewer cannot draw the text: its source, in the file viewer. */
  fallback?: ReactNode;
  /** Unsaved touch-ups exist, so the holder can ask before leaving them. */
  onTouchUpDirtyChange?: (dirty: boolean) => void;
  /** The page shown first: its name, or its number from 1 (a poster's diagram frame names one). */
  page?: string;
  /** Begins touch-up as soon as the file is read, as when a poster's diagram is opened to touch it up. */
  startTouchUp?: boolean;
  /** Escape, wherever the keyboard is, means leaving the holder rather than ending the touch-up (a poster's diagram, opened over it). */
  onEscape?: () => void;
}) {
  const { serverUrl, onOpenFile } = useDrawioFiles();
  const blockRef = useRef<HTMLDivElement>(null);
  const near = useNearViewport(blockRef, variant === "reply");
  const read = useFileText(path, xml === undefined, near);
  const text = xml ?? (read.status === "loaded" ? read.content : null);

  const inline = useRef<DrawioFrameHandle>(null);
  const enlargedFrame = useRef<DrawioFrameHandle>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const editors = { inline, enlarged: enlargedFrame };
  const touchUp = useTouchUp<DrawioFrameHandle, DrawioTouchUpState>({
    format: "drawio",
    path,
    text,
    failed: failure !== null,
    editors,
    contentToSave: async (frame, startedFrom) => {
      const saved = await frame.save();
      return spliceDrawioPage(startedFrom, saved.page, saved.xml);
    },
    words: {
      start: "Move boxes, re-attach wires, fix labels and add pictures here; anything more in draw.io",
      status: "touching up — drag boxes and wire ends, double-click a label, paste or drop a picture",
      removeBends: "Remove the bends of the selected wires — or of every wire of the page when none is selected — and let draw.io route them. Double-click a bend to remove just that one.",
    },
    onEscape: leaveOnEscape,
    onDirtyChange: onTouchUpDirtyChange,
  });
  const { touching, state, setState, setNotice, enlarged, setEnlarged, closeEnlarged, onEscape, textFor } = touchUp;
  // The page asked for, as the viewer counts it; or why the file has no such page
  const start = useMemo(() => {
    if (page === undefined || text === null) return { index: 0, problem: null };
    try {
      return { index: drawioPageIndex(text, page), problem: null };
    } catch (error) {
      return { index: 0, problem: error instanceof Error ? error.message : String(error) };
    }
  }, [page, text]);
  const started = useRef(false);
  useEffect(() => {
    if (!startTouchUp || started.current || text === null || start.problem !== null) return;
    started.current = true;
    void touchUp.begin("inline");
  });
  async function downloadSvg(where: Where) {
    setDownloadError(null);
    try {
      const svg = await editors[where].current!.exportSvg();
      download(svgFileName(path, svg.name), svg.svg, "image/svg+xml;charset=utf-8");
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : String(error));
    }
  }

  const pictureInput = useRef<HTMLInputElement>(null);
  const onPageLocked = useCallback(() => setNotice("Save or undo the touch-ups on this page before turning to another."), [setNotice]);

  function downloads(where: Where) {
    return (
      <>
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null || failure !== null} onClick={() => void downloadSvg(where)}
          title="Save the page shown as .svg — insert it as a picture in a document">
          ⤓ download SVG
        </button>
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null} onClick={() => text !== null && download(path.slice(path.lastIndexOf("/") + 1), text, "application/xml;charset=utf-8")}
          title="Save the .drawio file, to open or share it">
          ⤓ download .drawio
        </button>
      </>
    );
  }

  function touchUpControls(where: Where) {
    const editor = editors[where];
    return touchUp.controls(where, (<>
      <button type="button" className={DIAGRAM_ACTION} onClick={() => { pictureInput.current!.value = ""; pictureInput.current!.click(); }}
        title="Add a picture from this computer — or paste one, or drop it on the diagram">
        insert picture
      </button>
      <button type="button" className={DIAGRAM_ACTION} disabled={!state.selected} onClick={() => editor.current?.order("back")} title="Put the selection behind everything else, as a background">
        send to back
      </button>
      <button type="button" className={DIAGRAM_ACTION} disabled={!state.selected} onClick={() => editor.current?.order("front")} title="Put the selection in front of everything else">
        bring to front
      </button>
      <label className="inline-flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400" title="How the selected wires are drawn — or every wire of the page when none is selected — and new wires too">
        wires
        <select
          className={DIAGRAM_ACTION}
          aria-label="Wire style"
          value={state.wireStyle ?? "orthogonal"}
          onChange={(event) => {
            const style = event.target.value as DrawioWireStyle | "mixed";
            if (style !== "mixed") editor.current?.setWireStyle(style);
          }}
        >
          <option value="straight">straight</option>
          <option value="orthogonal">orthogonal</option>
          <option value="curved">curved</option>
          {state.wireStyle === "mixed" && <option value="mixed" disabled>mixed</option>}
        </select>
      </label>
    </>));
  }

  function messages(where: Where) {
    return (
      <>
        {touchUp.messages(where)}
        {downloadError && <span role="alert" className="text-red-600 dark:text-red-400">Could not download SVG: {downloadError}</span>}
      </>
    );
  }

  if (variant === "reply" && read.status === "failed") {
    return (
      <div ref={blockRef} role="alert" data-testid="drawio-block-missing" className="my-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
        The diagram <code>{path}</code> could not be shown: {read.message}
      </div>
    );
  }

  const frameFallback = fallback ?? <p className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">The diagram <code>{path}</code> could not be drawn.</p>;
  const controls = (
    <div className={`${DIAGRAM_ACTIONS} ${variant === "reply" ? "order-3" : "shrink-0 px-3 py-1.5"}`}>
      {touching !== "inline" && (
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null || touching !== null} onClick={() => setEnlarged(true)} aria-label="Show diagram at full size">
          ⤢ enlarge
        </button>
      )}
      {touching !== "inline" && downloads("inline")}
      {variant === "reply" && onOpenFile && (
        <button type="button" className={DIAGRAM_ACTION} onClick={() => onOpenFile(path)} title="Open the file in the file viewer">
          ↗ open
        </button>
      )}
      {variant === "viewer" && touchUpControls("inline")}
      {messages("inline")}
    </div>
  );

  return (
    <div
      ref={blockRef}
      data-testid={variant === "reply" ? "drawio-block-reply" : "drawio-block-viewer"}
      className={variant === "reply"
        ? "my-2 flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900"
        : "flex h-full flex-col"}
    >
      {/* One for both frames: chosen for the one being touched up */}
      <input
        ref={pictureInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="drawio-picture-input"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          if (touching !== null && files.length > 0) editors[touching].current?.insertPictures(files);
        }}
      />
      {variant === "viewer" && controls}
      {start.problem !== null && (
        <p role="alert" data-testid="drawio-block-page-problem" className="px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
          The diagram <code>{path}</code> {start.problem}; its first page is shown.
        </p>
      )}
      {text === null || !near ? (
        <div className="h-80 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/60" data-testid="drawio-block-loading" aria-label={`Loading ${path}`} />
      ) : (
        <DrawioFrame
          ref={inline}
          xml={textFor("inline")!}
          serverUrl={serverUrl}
          title={path}
          fallback={frameFallback}
          editing={touching === "inline"}
          insertable
          onNotice={setNotice}
          onTouchUpChange={setState}
          onPageLocked={onPageLocked}
          onEscape={onEscape}
          onRendered={setFailure}
          className={variant === "reply" ? "flex h-80 flex-col" : "flex min-h-[24rem] flex-1 flex-col"}
          page={page === undefined ? undefined : start.index}
        />
      )}
      {variant === "reply" && controls}
      <EnlargedView
        label={path}
        testId="drawio-enlarged"
        open={enlarged}
        onClose={closeEnlarged}
        anchorRef={blockRef}
        // As wide as the diagram and two lines high, whatever it says: its words change with each
        // touch-up, and the diagram must not move under the pointer for it
        actions={<div className="flex min-h-12 w-0 min-w-full flex-wrap content-start items-center gap-3">{downloads("enlarged")}{touchUpControls("enlarged")}{messages("enlarged")}</div>}
      >
        {text !== null && (
          <div style={{ width: "90vw", height: "75vh" }}>
            <DrawioFrame
              ref={enlargedFrame}
              xml={textFor("enlarged")!}
              serverUrl={serverUrl}
              title={`${path}, full size`}
              fallback={frameFallback}
              editing={touching === "enlarged"}
              insertable
              onNotice={setNotice}
              onTouchUpChange={setState}
              onPageLocked={onPageLocked}
              onEscape={onEscape}
              className="flex h-full flex-col"
            />
          </div>
        )}
      </EnlargedView>
    </div>
  );
}
