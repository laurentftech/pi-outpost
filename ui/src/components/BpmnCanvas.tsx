import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { useThemeContext } from "../theme/ThemeContext";
import { adoptBpmnStyles, bpmnGround } from "../util/bpmnStyles";
import { warningMessages } from "../util/bpmnWarnings";

export interface BpmnCanvasHandle {
  saveSVG(): Promise<{ svg: string }>;
}

interface BpmnCanvasProps {
  xml: string;
  onRendered: (failure: string | null) => void;
  /** Drawn, but for these parts of the file. */
  onWarnings?: (warnings: string[]) => void;
  className?: string;
}

interface CanvasService {
  resized(): void;
  zoom(scale: "fit-viewport", center: "auto"): number;
}

function fit(canvas: CanvasService, element: HTMLDivElement | null) {
  if (!element || element.clientWidth === 0 || element.clientHeight === 0) return;
  canvas.zoom("fit-viewport", "auto");
}

const BpmnCanvas = forwardRef<BpmnCanvasHandle, BpmnCanvasProps>(function BpmnCanvas({ xml, onRendered, onWarnings, className = "h-full min-h-[24rem] w-full" }, ref) {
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
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      if (!drawn.current) return;
      const canvas = instance.get<CanvasService>("canvas");
      canvas.resized();
      fit(canvas, container.current);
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
        fit(current.get<CanvasService>("canvas"), container.current);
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

  return <div ref={container} className={`${className} ${bpmnGround(theme)}`} data-testid="bpmn-canvas" />;
});

export default BpmnCanvas;
