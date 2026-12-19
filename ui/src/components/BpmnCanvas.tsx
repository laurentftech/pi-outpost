import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { useThemeContext } from "../theme/ThemeContext";
import { BpmnInspector, type DetailedElement } from "./BpmnDetails";
import { adoptBpmnStyles, bpmnGround } from "../util/bpmnStyles";
import { approachStep, findStep, markStep, unmarkStep, type DrawnElement } from "../util/bpmnStep";
import { warningMessages } from "../util/bpmnWarnings";

export interface BpmnCanvasHandle {
  saveSVG(): Promise<{ svg: string }>;
}

interface BpmnCanvasProps {
  xml: string;
  /** The id of the step that stands out, with its details beside the drawing. */
  step?: string;
  /** The reader chose a step, or none. */
  onInspect?: (id: string | undefined) => void;
  /** Told whether the diagram lacks that step. */
  onStep?: (missing: boolean) => void;
  onRendered: (failure: string | null) => void;
  /** Drawn, but for these parts of the file. */
  onWarnings?: (warnings: string[]) => void;
  className?: string;
}

interface CanvasService {
  resized(): void;
  zoom(scale: "fit-viewport", center: "auto"): number;
}

function fit(viewer: NavigatedViewer, element: HTMLDivElement | null, step: string | undefined) {
  if (!element || element.clientWidth === 0 || element.clientHeight === 0) return;
  viewer.get<CanvasService>("canvas").zoom("fit-viewport", "auto");
  const linked = step === undefined ? undefined : findStep(viewer, step);
  if (linked) approachStep(viewer, linked);
}

const BpmnCanvas = forwardRef<BpmnCanvasHandle, BpmnCanvasProps>(function BpmnCanvas({ xml, step, onInspect, onStep, onRendered, onWarnings, className = "h-full min-h-[24rem] w-full" }, ref) {
  const theme = useThemeContext();
  const container = useRef<HTMLDivElement>(null);
  const viewer = useRef<NavigatedViewer | null>(null);
  const generation = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const drawn = useRef(false);
  const callback = useRef(onRendered);
  callback.current = onRendered;
  const warn = useRef(onWarnings);
  warn.current = onWarnings;
  const linked = useRef({ step, onInspect, onStep });
  linked.current = { step, onInspect, onStep };
  const marked = useRef<DrawnElement | undefined>(undefined);
  // Set by a click: that step is under the pointer, so the drawing must not move to it
  const clicked = useRef<string | undefined>(undefined);
  const [inspected, setInspected] = useState<DetailedElement | null>(null);

  /** Makes the wanted step stand out, in place of the one before. */
  function show(instance: NavigatedViewer) {
    const { step: id, onStep: tell } = linked.current;
    if (marked.current) unmarkStep(instance, marked.current);
    const found = id === undefined ? undefined : findStep(instance, id);
    if (found) markStep(instance, found);
    marked.current = found;
    setInspected(found ?? null);
    tell?.(id !== undefined && found === undefined);
    return found;
  }

  useImperativeHandle(ref, () => ({
    async saveSVG() {
      if (!viewer.current || !drawn.current) throw new Error("the diagram is not drawn");
      const result = await viewer.current.saveSVG();
      return { svg: result.svg };
    },
  }), []);

  useEffect(() => {
    if (!container.current) return;
    adoptBpmnStyles(container.current);
    const instance = new NavigatedViewer({ container: container.current });
    viewer.current = instance;
    instance.on("element.click", ({ element }: { element: DetailedElement & { parent?: object } }) => {
      const chosen = element.labelTarget ?? element;
      // The ground of the drawing has no parent: a click there lets go
      clicked.current = element.parent === undefined ? undefined : chosen.id;
      linked.current.onInspect?.(clicked.current);
    });
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      if (!drawn.current) return;
      instance.get<CanvasService>("canvas").resized();
      fit(instance, container.current, linked.current.step);
    });
    if (observer && container.current) observer.observe(container.current);
    return () => {
      generation.current += 1;
      drawn.current = false;
      observer?.disconnect();
      instance.destroy();
      viewer.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = viewer.current;
    if (!instance) return;
    const mine = ++generation.current;
    let active = true;
    drawn.current = false;

    async function draw(current: NavigatedViewer) {
      try {
        const result = await current.importXML(xml);
        if (!active || mine !== generation.current) return;
        drawn.current = true;
        // What was marked went with the drawing before
        marked.current = undefined;
        show(current);
        fit(current, container.current, linked.current.step);
        callback.current(null);
        warn.current?.(warningMessages(result.warnings));
      } catch (error) {
        if (!active || mine !== generation.current) return;
        drawn.current = false;
        callback.current(error instanceof Error ? error.message : String(error));
      }
    }

    queue.current = queue.current.then(async () => {
      if (!active || mine !== generation.current) return;
      await draw(instance);
    });
    return () => {
      active = false;
    };
  }, [xml]);

  useEffect(() => {
    const instance = viewer.current;
    // Not drawn yet: the drawing shows it as it ends
    if (!instance || !drawn.current) return;
    const found = show(instance);
    if (found && step !== clicked.current) approachStep(instance, found);
  }, [step]);

  return (
    <div className={`${className} relative ${bpmnGround(theme)}`} data-testid="bpmn-canvas">
      <div ref={container} className="absolute inset-0" />
      {inspected && <BpmnInspector element={inspected} onClose={() => onInspect?.(undefined)} />}
    </div>
  );
});

export default BpmnCanvas;
