import { describe, expect, it, vi } from "vitest";
import { approachStep, findStep, LINKED, markStep, type DrawnDiagram } from "./bpmnStep";

const task = { id: "Task", x: 100, y: 200, width: 120, height: 80 };
const flow = { id: "Flow", waypoints: [{ x: 0, y: 0 }, { x: 50, y: 10 }, { x: 90, y: 10 }] };

const main = { id: "Main" };

function diagram(scale: number, roots = { shown: main, of: main }) {
  const canvas = {
    findRoot: () => roots.of,
    getRootElement: () => roots.shown,
    setRootElement: vi.fn(),
    addMarker: vi.fn(),
    viewbox: vi.fn((_box?: object) => ({ outer: { width: 600, height: 300 }, scale })),
  };
  const services: Record<string, unknown> = { canvas, elementRegistry: { get: (id: string) => [task, flow].find((each) => each.id === id) } };
  return { canvas, drawn: { get: (name: string) => services[name] } as DrawnDiagram };
}

describe("the step a link leads to", () => {
  it("is found by its id, and marked", () => {
    const { canvas, drawn } = diagram(1);
    expect(findStep(drawn, "Nowhere")).toBeUndefined();
    const found = findStep(drawn, "Task")!;
    markStep(drawn, found);
    expect(canvas.addMarker).toHaveBeenCalledWith(task, LINKED);
    expect(canvas.setRootElement).not.toHaveBeenCalled();
  });

  it("is shown on its own plane when a collapsed sub-process holds it", () => {
    const inside = { id: "Inside" };
    const { canvas, drawn } = diagram(1, { shown: main, of: inside });
    findStep(drawn, "Task");
    expect(canvas.setRootElement).toHaveBeenCalledWith(inside);
  });

  it("stays in a diagram that can be read whole, and is brought near in one that cannot", () => {
    const whole = diagram(0.8);
    approachStep(whole.drawn, task);
    expect(whole.canvas.viewbox).toHaveBeenCalledTimes(1);
    const large = diagram(0.2);
    approachStep(large.drawn, task);
    expect(large.canvas.viewbox).toHaveBeenLastCalledWith({ x: 160 - 500, y: 240 - 250, width: 1000, height: 500 });
    approachStep(large.drawn, flow);
    expect(large.canvas.viewbox).toHaveBeenLastCalledWith({ x: 50 - 500, y: 10 - 250, width: 1000, height: 500 });
  });
});
