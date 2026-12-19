/**
 * Editor of a BPMN diagram: `bpmn-js`'s modeller, with its palette, context pad, type menu,
 * copy and paste and search. What is added here is removing bends, the details an element's
 * drawing does not show (`BpmnDetails`), and what the library needs inside a shadow root.
 *
 * Mounted for one touch-up: the text it is given first is the one it edits, and a later `xml` is
 * ignored, as drawing it would drop the reader's edits and their undo. A file holding nothing yet
 * starts from a process with its start event.
 */
import { forwardRef, useEffect, useImperativeHandle, useReducer, useRef } from "react";
import Modeler from "bpmn-js/lib/Modeler";
import { keepBpmnText, leavesOut, saysTheSame } from "../util/bpmnKeepText";
import { useThemeContext } from "../theme/ThemeContext";
import { keepDataLinks } from "../util/bpmnDataLinks";
import { looseProcessEditing } from "../util/bpmnLooseProcess";
import { adoptBpmnStyles, bpmnGround } from "../util/bpmnStyles";
import { findStep } from "../util/bpmnStep";
import { warningMessages } from "../util/bpmnWarnings";
import { BpmnDetails, type Change, type DetailedElement, type DetailsModel } from "./BpmnDetails";
import type { TouchUpEditor, TouchUpState } from "./touchUp";

export interface BpmnEditorHandle extends TouchUpEditor {
  saveSVG(): Promise<{ svg: string }>;
  /**
   * The edited diagram, in the text the file had wherever nothing changed; or written anew when
   * that fails, with something of it `lost`: its comments, or what the editor does not read.
   */
  save(): Promise<{ xml: string; lost: boolean }>;
  /** Ends the innermost thing under way — a field, a label, a menu, the search, a tool or a drag; false when there was none. */
  cancelGesture(): boolean;
}

interface BpmnEditorProps {
  xml: string;
  /** The id of the step to select as the touch-up begins. */
  step?: string;
  onStep?: (missing: boolean) => void;
  onRendered: (failure: string | null) => void;
  /** Drawn, but for these parts of the file. */
  onWarnings?: (warnings: string[]) => void;
  onChange: (state: TouchUpState) => void;
  className?: string;
}

interface Point { x: number; y: number }
interface DiagramElement extends DetailedElement {
  parent?: DiagramElement;
  /** Set on an arrow. */
  waypoints?: Point[];
  source?: Box;
  target?: Box;
}
interface Box extends Point { width: number; height: number }
type Listener = (event: { trigger?: string }) => void;

/** The services used here, typed as loosely as this file needs them. */
interface Services {
  canvas: {
    resized(): void;
    getRootElement(): DiagramElement;
    viewbox(): { inner: Box; outer: { width: number; height: number } };
    viewbox(box: Box): void;
  };
  commandStack: { undo(): void; redo(): void; canUndo(): boolean; canRedo(): boolean; execute(command: string, context: object): void; registerHandler(command: string, handler: unknown): void };
  directEditing: { isActive(): boolean; cancel(): void; complete(): void };
  dragging: { context(): unknown; cancel(): void };
  elementRegistry: { filter(keep: (element: DiagramElement) => boolean): DiagramElement[] };
  eventBus: { on(event: string | string[], listener: Listener): void };
  hoverFix: { _findTargetGfx(event: Event): Element | null | undefined };
  layouter: { layoutConnection(connection: DiagramElement, hints: object): Point[] };
  moddle: { create: DetailsModel["create"]; ids: { nextPrefixed(prefix: string): string }; fromXML(xml: string): Promise<{ rootElement: unknown; warnings: unknown[] }>; toXML(element: unknown, options: object): Promise<{ xml: string }> };
  modeling: { layoutConnection(connection: DiagramElement, hints: object): void; updateWaypoints(connection: DiagramElement, waypoints: Point[]): void; updateModdleProperties(element: DetailedElement, target: Change["target"], properties: Change["properties"]): void };
  popupMenu: { isOpen(): boolean; close(): void; _ensureVisible(menu: HTMLElement, asked: Point): Point };
  searchPad: { isOpen(): boolean; open(): void; close(): void };
  selection: { get(): DiagramElement[]; select(element: object): void };
}

const NEW_DIAGRAM = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="StartEvent_1_di" bpmnElement="StartEvent_1">
        <dc:Bounds x="180" y="160" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const FROM_NOTHING = { waypoints: [] };
const REMOVE_BENDS = "touchUp.removeBends";
const SET_DETAILS = "touchUp.setDetails";

const interior = (points: Point[]) => points.slice(1, -1);
const samePoints = (a: Point[], b: Point[]) =>
  a.length === b.length && a.every((point, index) => Math.abs(point.x - b[index]!.x) < 1 && Math.abs(point.y - b[index]!.y) < 1);

/** A diagram written the one way its library writes, with what of it could not be read. */
async function canonical(moddle: Services["moddle"], xml: string): Promise<{ xml: string; unread: string[] }> {
  const { rootElement, warnings } = await moddle.fromXML(xml);
  return { xml: (await moddle.toXML(rootElement, {})).xml, unread: warningMessages(warnings) };
}

/**
 * An arrow's own two ends, when a level or upright line between them crosses neither of its
 * shapes. Routed from the shapes' middles instead, ends a pixel or two apart get a step.
 */
function endToEnd({ waypoints, source, target }: DiagramElement): Point[] | null {
  const from = waypoints![0]!;
  const to = waypoints!.at(-1)!;
  if (Math.abs(from.x - to.x) >= 1 && Math.abs(from.y - to.y) >= 1) return null;
  const crosses = (box: Box | undefined) => box !== undefined
    && Math.max(from.x, to.x) > box.x + 1 && Math.min(from.x, to.x) < box.x + box.width - 1
    && Math.max(from.y, to.y) > box.y + 1 && Math.min(from.y, to.y) < box.y + box.height - 1;
  if (source === target || crosses(source) || crosses(target)) return null;
  return [{ x: from.x, y: from.y }, { x: to.x, y: to.y }];
}

/**
 * Where a menu goes: at `asked`, or as near as it stays over the drawing. The library keeps it in
 * the window only, where the application's own bars cover it.
 */
function placeMenu(container: HTMLElement, menu: HTMLElement, asked: Point): Point {
  const bounds = container.getBoundingClientRect();
  menu.style.maxHeight = `${bounds.height - 16}px`;
  menu.style.overflowY = "auto";
  const { width, height } = menu.getBoundingClientRect();
  return {
    x: Math.max(bounds.left + 8, Math.min(asked.x, bounds.right - 8 - width)),
    y: Math.max(bounds.top + 8, Math.min(asked.y, bounds.bottom - 8 - height)),
  };
}

class Session {
  readonly modeler: Modeler;
  /** What the editor writes for the file before any edit, to tell the edits from its own habits. */
  before = "";
  /** A field of the details holds something typed and not yet in the diagram. */
  pending = false;
  // The edits done, one token each: the same place in the undo history can hold another edit
  private history: object[] = [{}];
  private at = 0;
  private clean = this.history[0];
  private saved = this.history[0];

  constructor(container: HTMLElement, report: (state: TouchUpState) => void) {
    this.modeler = new Modeler({ container, additionalModules: [keepDataLinks, looseProcessEditing] });
    const commandStack = this.get("commandStack");
    const modeling = this.get("modeling");
    // One command over all the wires, so one undo puts every bend back
    commandStack.registerHandler(REMOVE_BENDS, function RemoveBends(this: { preExecute?: unknown }) {
      this.preExecute = ({ wires }: { wires: DiagramElement[] }) => {
        for (const wire of wires) {
          const line = endToEnd(wire);
          if (line === null) modeling.layoutConnection(wire, FROM_NOTHING);
          else modeling.updateWaypoints(wire, line);
        }
      };
    });
    commandStack.registerHandler(SET_DETAILS, function SetDetails(this: { preExecute?: unknown }) {
      this.preExecute = ({ element, changes }: { element: DetailedElement; changes: Change[] }) => {
        for (const { target, properties } of changes) modeling.updateModdleProperties(element, target, properties);
      };
    });
    this.get("popupMenu")._ensureVisible = (menu, asked) => placeMenu(container, menu, asked);
    const root = container.getRootNode();
    if (root instanceof ShadowRoot) this.workInside(root);
    this.get("eventBus").on("commandStack.changed", ({ trigger }) => {
      if (trigger === "execute") {
        this.history.length = ++this.at;
        this.history.push({});
      } else if (trigger === "undo") this.at -= 1;
      else if (trigger === "redo") this.at += 1;
      report(this.state());
    });
    this.get("eventBus").on(["selection.changed", "root.set"], () => report(this.state()));
  }

  get<K extends keyof Services>(name: K): Services[K] {
    return this.modeler.get<Services[K]>(name);
  }

  state(): TouchUpState {
    const commandStack = this.get("commandStack");
    return {
      dirty: this.pending || this.history[this.at] !== this.clean,
      canUndo: commandStack.canUndo(),
      canRedo: commandStack.canRedo(),
      bends: this.bentWires().reduce((sum, wire) => sum + interior(wire.waypoints!).length, 0),
    };
  }

  markSaved() {
    this.saved = this.history[this.at];
  }

  markClean() {
    this.clean = this.saved;
  }

  /** The selected wires, or else every one shown, whose bends are not those they would be given anyway. */
  bentWires(): DiagramElement[] {
    const selected = this.get("selection").get().filter((element) => element.waypoints !== undefined);
    const root = this.get("canvas").getRootElement();
    const shown = (element: DiagramElement | undefined): boolean => element !== undefined && (element === root || shown(element.parent));
    const wires = selected.length > 0 ? selected : this.get("elementRegistry").filter((element) => element.waypoints !== undefined && shown(element));
    const layouter = this.get("layouter");
    return wires.filter((wire) => {
      const bends = interior(wire.waypoints!);
      if (bends.length === 0) return false;
      const straightened = interior(endToEnd(wire) ?? layouter.layoutConnection(wire, FROM_NOTHING));
      return straightened.length <= bends.length && !samePoints(straightened, bends);
    });
  }

  /** The element the details are about: the selected one, the process when none is, nothing when several are. */
  detailed(): DetailedElement | null {
    const selected = this.get("selection").get();
    return selected.length > 1 ? null : selected[0] ?? this.get("canvas").getRootElement();
  }

  details(): DetailsModel {
    const moddle = this.get("moddle");
    return {
      definitions: this.modeler.getDefinitions() as unknown as DetailsModel["definitions"],
      create: (type, properties) => moddle.create(type, properties),
      nextId: (prefix) => moddle.ids.nextPrefixed(prefix),
      apply: (element, changes) => this.get("commandStack").execute(SET_DETAILS, { element, changes }),
    };
  }

  /** The whole diagram in view, beside the palette rather than under it. */
  fit(container: HTMLElement) {
    const canvas = this.get("canvas");
    const { inner, outer } = canvas.viewbox();
    const left = (container.querySelector<HTMLElement>(".djs-palette")?.offsetWidth ?? 0) + 40;
    const free = { width: Math.max(outer.width - left - 20, 50), height: Math.max(outer.height - 40, 50) };
    const scale = Math.min(1, free.width / Math.max(inner.width, 1), free.height / Math.max(inner.height, 1));
    canvas.viewbox({
      x: inner.x - (left + (free.width - inner.width * scale) / 2) / scale,
      y: inner.y - (20 + (free.height - inner.height * scale) / 2) / scale,
      width: outer.width / scale,
      height: outer.height / scale,
    });
  }

  /**
   * Two places where the library asks the document what is under the pointer, which inside a
   * shadow root answers with its host: the shape a drag starts over, and whether a click was in
   * the menu — taken for one outside, it closed the menu instead of choosing from it.
   */
  private workInside(root: ShadowRoot) {
    this.get("hoverFix")._findTargetGfx = (event) =>
      event instanceof MouseEvent ? root.elementFromPoint(event.clientX, event.clientY)?.closest("svg, .djs-element") : undefined;
    const popupMenu = this.get("popupMenu");
    const close = popupMenu.close.bind(popupMenu);
    let inMenu = false;
    this.onClick = (event) => {
      inMenu = event.composedPath().some((node) => node instanceof Element && node.classList.contains("djs-popup"));
      // Once the document's own listener has run: the menu's entries then close it themselves
      if (inMenu) root.addEventListener("click", () => { inMenu = false; }, { capture: true, once: true });
    };
    window.addEventListener("click", this.onClick, true);
    popupMenu.close = () => {
      if (!inMenu) close();
    };
  }

  private onClick: ((event: MouseEvent) => void) | undefined;

  destroy() {
    if (this.onClick) window.removeEventListener("click", this.onClick, true);
    this.modeler.destroy();
  }
}

const BpmnEditor = forwardRef<BpmnEditorHandle, BpmnEditorProps>(function BpmnEditor({ xml, step, onStep, onRendered, onWarnings, onChange, className = "h-full min-h-[24rem] w-full" }, ref) {
  const theme = useThemeContext();
  const container = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  // What the details show is the diagram's own state, read again at each of its changes
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const session = useRef<Session | null>(null);
  const callbacks = useRef({ onRendered, onWarnings, onChange });
  callbacks.current = { onRendered, onWarnings, onChange };
  const linked = useRef({ step, onStep });
  linked.current = { step, onStep };
  const first = useRef(xml.trim() === "" ? NEW_DIAGRAM : xml);

  function current(): Session {
    if (session.current === null) throw new Error("the diagram is not drawn");
    return session.current;
  }

  /** Leaves the field being typed in, which writes it; false when there is none. */
  function leaveField(): boolean {
    const field = details.current?.querySelector<HTMLElement>("input:focus, textarea:focus");
    field?.blur();
    return field != null;
  }

  useImperativeHandle(ref, () => ({
    saveSVG: async () => ({ svg: (await current().modeler.saveSVG()).svg }),
    async save() {
      const editing = current();
      const { modeler, before } = editing;
      leaveField();
      const directEditing = editing.get("directEditing");
      if (directEditing.isActive()) directEditing.complete();
      editing.markSaved();
      const { xml: after } = await modeler.saveXML({ format: true });
      if (after === undefined) throw new Error("the editor wrote nothing");
      // From the text first drawn, at every save: `before` is that text, not the last one saved
      const kept = keepBpmnText(first.current, before, after);
      const moddle = editing.get("moddle");
      const [original, drawn] = [await canonical(moddle, first.current), await canonical(moddle, before)];
      if (kept !== null) {
        try {
          const read = await canonical(moddle, kept);
          const edited = await canonical(moddle, after);
          // Trusted only if it reads back as the same edit, and refers to nothing missing that neither text does
          const unread = [...original.unread, ...edited.unread];
          if (read.unread.every((each) => unread.includes(each)) && saysTheSame({ original: original.xml, before: drawn.xml, after: edited.xml, kept: read.xml })) {
            return { xml: kept, lost: false };
          }
        } catch {
          // Not readable: the editor's own text is
        }
      }
      return { xml: after, lost: first.current.includes("<!--") || original.unread.length > 0 || leavesOut(original.xml, drawn.xml) };
    },
    markClean() {
      session.current?.markClean();
      if (session.current) callbacks.current.onChange(session.current.state());
    },
    undo: () => session.current?.get("commandStack").undo(),
    redo: () => session.current?.get("commandStack").redo(),
    removeBends() {
      const wires = session.current?.bentWires() ?? [];
      if (wires.length > 0) session.current!.get("commandStack").execute(REMOVE_BENDS, { wires });
    },
    cancelGesture() {
      if (session.current === null) return false;
      if (leaveField()) return true;
      const directEditing = session.current.get("directEditing");
      const dragging = session.current.get("dragging");
      const popupMenu = session.current.get("popupMenu");
      const searchPad = session.current.get("searchPad");
      if (popupMenu.isOpen()) popupMenu.close();
      else if (searchPad.isOpen()) searchPad.close();
      else if (directEditing.isActive()) directEditing.cancel();
      else if (dragging.context()) dragging.cancel();
      else return false;
      return true;
    },
  }), []);

  useEffect(() => {
    const element = container.current!;
    adoptBpmnStyles(element);
    const made = new Session(element, (state) => {
      if (session.current !== made) return;
      callbacks.current.onChange(state);
      redraw();
    });
    let open = true;
    let fitted = false;
    function fit() {
      const canvas = made.get("canvas");
      canvas.resized();
      // Once: a bar that wraps onto a second line must not move what the reader is working on
      if (fitted || element.clientWidth === 0 || element.clientHeight === 0) return;
      fitted = true;
      made.fit(element);
    }
    // Wherever the focus was left — a button of the bar, a menu just closed — as the viewer's own
    // search finds nothing in a drawing. Not from a field or the conversation beside it
    function onFind(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f" || session.current !== made || element.clientWidth === 0) return;
      const origin = event.composedPath()[0];
      const outside = origin instanceof Element && !element.contains(origin);
      if (outside && origin.closest('input, textarea, select, [contenteditable="true"], [data-composer-area], main')) return;
      event.preventDefault();
      event.stopPropagation();
      const searchPad = made.get("searchPad");
      if (!searchPad.isOpen()) searchPad.open();
    }
    document.addEventListener("keydown", onFind, true);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      if (session.current === made) fit();
    });
    observer?.observe(element);
    void (async () => {
      try {
        const { warnings } = await made.modeler.importXML(first.current);
        if (!open) return;
        made.before = (await made.modeler.saveXML({ format: true })).xml ?? "";
        if (!open) return;
        session.current = made;
        const { step: id, onStep: tell } = linked.current;
        const found = id === undefined ? undefined : findStep(made.modeler, id);
        fit();
        if (found) made.get("selection").select(found);
        tell?.(id !== undefined && found === undefined);
        callbacks.current.onRendered(null);
        callbacks.current.onWarnings?.(warningMessages(warnings));
        callbacks.current.onChange(made.state());
        redraw();
      } catch (error) {
        if (open) callbacks.current.onRendered(error instanceof Error ? error.message : String(error));
      }
    })();
    return () => {
      open = false;
      session.current = null;
      document.removeEventListener("keydown", onFind, true);
      observer?.disconnect();
      made.destroy();
    };
  }, []);

  const shown = session.current;
  return (
    <div className={`${className} relative ${bpmnGround(theme)}`} data-testid="bpmn-editor">
      {/* Out of the flow, so the height the block gives is the canvas's whether fixed or stretched */}
      <div ref={container} className="absolute inset-0" />
      <div ref={details}>
        {shown !== null && (
          <BpmnDetails
            model={shown.details()}
            element={shown.detailed()}
            onPending={(pending) => {
              if (shown.pending === pending) return;
              shown.pending = pending;
              callbacks.current.onChange(shown.state());
            }}
          />
        )}
      </div>
    </div>
  );
});

export default BpmnEditor;
