/**
 * Touch-up of a drawn diagram, the same for every format: where it happens, the file it started
 * from, the bar, saving and leaving. `DrawioBlock` and `BpmnBlock` supply the editor that draws.
 *
 * A save goes through the server's modification-time guard: a file that moved since the touch-up
 * began is refused, not overwritten.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { DIAGRAM_ACTION } from "./diagramControls";
import { useDrawioFiles } from "./drawioFiles";
import { FileIoError } from "../fileIo";

/** Where a diagram is drawn: in its block, or in the full-size view over the application. */
export type Where = "inline" | "enlarged";

/** What an editor reports after each edit, undo, redo, save or selection. */
export interface TouchUpState {
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** How many bends removing them would take away, from the selected wires or else from every one. */
  bends?: number;
}

/** What the bar asks of an editor. */
export interface TouchUpEditor {
  /** The last save is on disk: what it held is no longer dirty. */
  markClean(): void;
  undo(): void;
  redo(): void;
  removeBends(): void;
}

const CLEAN: TouchUpState = { dirty: false, canUndo: false, canRedo: false };
const DISCARD = "Discard the unsaved touch-ups to this diagram?";

interface TouchUpOptions<E extends TouchUpEditor> {
  /** Prefix of the test ids: `drawio`, `bpmn`. */
  format: string;
  path: string;
  /** The file's text as the holder has it; null until it is read. */
  text: string | null;
  /** The diagram could not be drawn, so there is nothing to touch up. */
  failed: boolean;
  /** False where what is drawn is not the file: a draft beside its editor. */
  offered?: boolean;
  editors: Record<Where, RefObject<E | null>>;
  /** The whole file to write, from the editor and the text the touch-up started on. */
  contentToSave: (editor: E, startedFrom: string) => Promise<string>;
  words: { start: string; status: string; removeBends: string };
  /** Cancels a label being typed or a drag under way; true when Escape was used up by it. */
  cancelGesture?: (editor: E) => boolean;
  /** Escape leaves the holder instead of ending the touch-up (a poster's diagram, opened over it). */
  onEscape?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function useTouchUp<E extends TouchUpEditor, S extends TouchUpState = TouchUpState>({
  format, path, text, failed, offered = true, editors, contentToSave, words, cancelGesture, onEscape: leaveOnEscape, onDirtyChange,
}: TouchUpOptions<E>) {
  const { fileIo } = useDrawioFiles();
  const [enlarged, setEnlarged] = useState(false);
  const [touching, setTouching] = useState<Where | null>(null);
  const baseline = useRef<{ content: string; mtimeMs: number } | null>(null);
  // The holder's text when the baseline was taken: it may still be the older one, for a moment
  const heldText = useRef<string | null>(null);
  const latestText = useRef(text);
  latestText.current = text;
  const [state, setState] = useState<S>(CLEAN as S);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = touching !== null && state.dirty;

  // The file saved from elsewhere (a desktop application, the agent) during a touch-up holding
  // nothing unsaved: the touch-up starts again on it, drawn, rather than on a version that is
  // gone. With touch-ups unsaved it waits, and their save is refused.
  const restartOn = useRef<Where | null>(null);
  useEffect(() => {
    if (touching === null || baseline.current === null || text === null) return;
    if (text === baseline.current.content) {
      heldText.current = text;
      return;
    }
    if (state.dirty || text === heldText.current) return;
    restartOn.current = touching;
    baseline.current = null;
    setState(CLEAN as S);
    setTouching(null);
  }, [text, touching, state.dirty]);
  useEffect(() => {
    if (touching !== null || restartOn.current === null) return;
    const where = restartOn.current;
    restartOn.current = null;
    void begin(where);
  });

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  async function begin(where: Where) {
    if (fileIo === undefined || touching !== null) return;
    setProblem(null);
    setNotice(null);
    try {
      // The file as it is on disk now, with the time the save will be checked against
      const read = await fileIo.read(path);
      baseline.current = read;
      heldText.current = latestText.current;
      setState(CLEAN as S);
      setTouching(where);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }

  function end(): boolean {
    if (dirty && !window.confirm(DISCARD)) return false;
    setTouching(null);
    setState(CLEAN as S);
    setProblem(null);
    setNotice(null);
    baseline.current = null;
    return true;
  }

  async function save() {
    const where = touching;
    const start = baseline.current;
    if (where === null || start === null || fileIo === undefined || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setProblem(null);
    try {
      const content = await contentToSave(editors[where].current!, start.content);
      const { mtimeMs } = await fileIo.write(path, content, start.mtimeMs);
      // Left while the write was under way: there is no touch-up to carry on
      if (baseline.current !== start) return;
      baseline.current = { content, mtimeMs };
      heldText.current = latestText.current;
      editors[where].current?.markClean();
    } catch (error) {
      setProblem(error instanceof FileIoError && error.reason === "conflict"
        ? "The file changed on disk, or was removed, since this touch-up began, so it was not saved. Leave without saving to see what is there now."
        : `Could not save: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function closeEnlarged() {
    if (touching === "enlarged" && !end()) return;
    setEnlarged(false);
  }

  // Escape belongs to this diagram while touching up or enlarged. Catch it before
  // the file viewer closes the document underneath the diagram as well.
  const escape = useRef(() => {});
  escape.current = () => {
    const editor = touching === null ? null : editors[touching].current;
    if (editor !== null && cancelGesture?.(editor)) return;
    if (leaveOnEscape) leaveOnEscape();
    else if (touching !== null) end();
    else if (enlarged) closeEnlarged();
  };
  const onEscape = useCallback(() => escape.current(), []);
  // Before the first paint: an Escape pressed as the editor appears is already this diagram's
  useLayoutEffect(() => {
    if (touching === null && !enlarged) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onEscape();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [touching, enlarged, onEscape]);

  /** The touch-up button, or the bar while touching up; `extra` is what only this format has. */
  function controls(where: Where, extra?: ReactNode) {
    if (touching !== where) {
      return offered && fileIo !== undefined && touching === null && !failed ? (
        <button type="button" className={DIAGRAM_ACTION} disabled={text === null} onClick={() => void begin(where)} title={words.start}>
          ✎ touch up
        </button>
      ) : null;
    }
    const editor = editors[where];
    return (
      <>
        <button type="button" className={DIAGRAM_ACTION} disabled={!state.dirty || saving} onClick={() => void save()}>
          {saving ? "saving…" : "✓ save"}
        </button>
        <button type="button" className={DIAGRAM_ACTION} disabled={!state.canUndo} onClick={() => editor.current?.undo()} title="Undo (⌘Z / Ctrl+Z)">
          ↶ undo
        </button>
        <button type="button" className={DIAGRAM_ACTION} disabled={!state.canRedo} onClick={() => editor.current?.redo()} title="Redo (⇧⌘Z / Ctrl+Y)">
          ↷ redo
        </button>
        {extra}
        <button type="button" className={DIAGRAM_ACTION} disabled={!state.bends} onClick={() => editor.current?.removeBends()} title={words.removeBends}>
          remove bends
        </button>
        <button type="button" className={DIAGRAM_ACTION} onClick={() => end()} title="Leave touch-up (Escape); unsaved touch-ups are asked about first">
          done
        </button>
        <span className="text-xs text-zinc-500 dark:text-zinc-400" data-testid={`${format}-touchup-status`}>
          {state.dirty ? "● unsaved" : words.status}
        </span>
      </>
    );
  }

  function messages(where: Where) {
    return (
      <>
        {touching === where && problem && (
          <span role="alert" data-testid={`${format}-touchup-problem`} className="text-red-600 dark:text-red-400">{problem}</span>
        )}
        {touching === where && notice && <span role="status" className="text-amber-700 dark:text-amber-300">{notice}</span>}
        {touching === null && problem && <span role="alert" className="text-red-600 dark:text-red-400">Could not start touch-up: {problem}</span>}
      </>
    );
  }

  return {
    touching,
    state,
    setState,
    setNotice,
    enlarged,
    setEnlarged,
    closeEnlarged,
    begin,
    onEscape,
    controls,
    messages,
    /** A touch-up works on the file as it was read when it began, whatever the holder shows. */
    textFor: (where: Where) => (touching === where && baseline.current !== null ? baseline.current.content : text),
  };
}
