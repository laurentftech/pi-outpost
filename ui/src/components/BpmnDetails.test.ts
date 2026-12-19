// @ts-expect-error -- it carries types only for its own model, not for this entry point
import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";
import { detailFields, type Change, type DetailsModel } from "./BpmnDetails";

const moddle = new (BpmnModdle as unknown as new () => { create(type: string, properties?: object): Holder })();
interface Holder { $type: string; $instanceOf(type: string): boolean; get(name: string): any; set(name: string, value: unknown): void }

function setting() {
  const definitions = moddle.create("bpmn:Definitions", { rootElements: [] });
  let next = 0;
  const model: DetailsModel = {
    definitions,
    create: (type, properties) => moddle.create(type, properties),
    nextId: (prefix) => `${prefix}${++next}`,
    apply: () => {},
  };
  const labels = (object: Holder) => detailFields(model, object).map(({ label }) => label);
  function write(object: Holder, label: string, value: string) {
    const changes: Change[] = detailFields(model, object).find((field) => field.label === label)!.changes(value);
    for (const { target, properties } of changes) for (const [name, each] of Object.entries(properties)) (target as Holder).set(name, each);
  }
  return { definitions, labels, write };
}

describe("detailFields", () => {
  it("offers a condition only on a flow out of something that decides", () => {
    const { labels } = setting();
    const from = (type: string) => moddle.create("bpmn:SequenceFlow", { sourceRef: moddle.create(type) });
    expect(labels(from("bpmn:UserTask"))).toEqual(["Condition", "Documentation"]);
    expect(labels(from("bpmn:ExclusiveGateway"))).toContain("Condition");
    expect(labels(from("bpmn:StartEvent"))).toEqual(["Documentation"]);
    expect(labels(from("bpmn:ParallelGateway"))).toEqual(["Documentation"]);
  });

  it("keeps the expression that is there, with its language, and removes it when emptied", () => {
    const { write } = setting();
    const held = moddle.create("bpmn:FormalExpression", { body: "a", language: "feel" });
    const flow = moddle.create("bpmn:SequenceFlow", { sourceRef: moddle.create("bpmn:Task"), conditionExpression: held });
    write(flow, "Condition", "b");
    expect(flow.get("conditionExpression")).toBe(held);
    expect(held.get("body")).toBe("b");
    expect(held.get("language")).toBe("feel");
    write(flow, "Condition", "");
    expect(flow.get("conditionExpression")).toBeUndefined();
  });

  it("refers to one message by name, made once and shared", () => {
    const { definitions, write } = setting();
    const events = ["bpmn:EndEvent", "bpmn:StartEvent"].map((type) => moddle.create(type, { eventDefinitions: [moddle.create("bpmn:MessageEventDefinition")] }));
    for (const event of events) write(event, "Message name", "Accepted");
    expect(definitions.get("rootElements")).toHaveLength(1);
    const refs = events.map((event) => event.get("eventDefinitions")[0].get("messageRef"));
    expect(refs[0]).toBe(refs[1]);
    write(events[0]!, "Message name", "");
    expect(events[0]!.get("eventDefinitions")[0].get("messageRef")).toBeUndefined();
    expect(events[1]!.get("eventDefinitions")[0].get("messageRef").get("name")).toBe("Accepted");
  });

  it("says when a timer fires in one way at a time", () => {
    const { labels, write } = setting();
    const timer = moddle.create("bpmn:TimerEventDefinition");
    const event = moddle.create("bpmn:StartEvent", { eventDefinitions: [timer] });
    expect(labels(event)).toEqual(["On date", "After a duration", "Repeating", "Documentation"]);
    write(event, "Repeating", "R3/P1D");
    write(event, "After a duration", "PT2H");
    expect(timer.get("timeDuration").get("body")).toBe("PT2H");
    expect(timer.get("timeCycle")).toBeUndefined();
    // Emptying another leaves the one there is
    write(event, "On date", "");
    expect(timer.get("timeDuration").get("body")).toBe("PT2H");
  });

  it("offers a conditional event's condition and a process's name", () => {
    const { labels, write } = setting();
    const definition = moddle.create("bpmn:ConditionalEventDefinition");
    write(moddle.create("bpmn:StartEvent", { eventDefinitions: [definition] }), "Condition", "stock < 5");
    expect(definition.get("condition").get("body")).toBe("stock < 5");
    const process = moddle.create("bpmn:Process");
    expect(labels(process)).toEqual(["Process name", "Documentation"]);
    write(process, "Process name", "Review");
    expect(process.get("name")).toBe("Review");
  });

  it("writes and empties the first documentation, leaving the others", () => {
    const { write } = setting();
    const task = moddle.create("bpmn:Task", { documentation: [moddle.create("bpmn:Documentation", { text: "one" }), moddle.create("bpmn:Documentation", { text: "two" })] });
    write(task, "Documentation", "1");
    expect(task.get("documentation").map((each: Holder) => each.get("text"))).toEqual(["1", "two"]);
    write(task, "Documentation", "");
    expect(task.get("documentation").map((each: Holder) => each.get("text"))).toEqual(["two"]);
  });
});
