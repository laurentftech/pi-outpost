/**
 * What a BPMN element holds that its drawing does not show: documentation, the condition of a
 * flow, when a timer fires, which message or signal an event is about. Shown beside the canvas
 * for the selected element, or for the process when nothing is selected. `BpmnInspector` shows
 * the same outside a touch-up, to read.
 *
 * A field is written when it is left, as one step of the diagram's own undo history.
 */
import { useState } from "react";

interface Moddle { $type: string; $instanceOf(type: string): boolean; get(name: string): unknown }
export interface DetailedElement { id: string; businessObject?: Moddle; labelTarget?: DetailedElement }

/** One write to the diagram: `target` is the element's own object, or one inside it. */
export interface Change { target: Moddle; properties: Record<string, unknown> }
export interface DetailsModel {
  definitions: Moddle;
  create(type: string, properties: object): Moddle;
  nextId(prefix: string): string;
  /** All of `changes` as one step to undo. */
  apply(element: DetailedElement, changes: Change[]): void;
}

interface Field { label: string; value: string; multiline?: boolean; hint?: string; changes(model: DetailsModel, value: string): Change[] }

/** What an event or a task refers to, by name: the property that refers, and the type referred to. */
const REFERENCES: Record<string, [property: string, type: string]> = {
  "bpmn:MessageEventDefinition": ["messageRef", "Message"],
  "bpmn:SignalEventDefinition": ["signalRef", "Signal"],
  "bpmn:ErrorEventDefinition": ["errorRef", "Error"],
  "bpmn:EscalationEventDefinition": ["escalationRef", "Escalation"],
  "bpmn:SendTask": ["messageRef", "Message"],
  "bpmn:ReceiveTask": ["messageRef", "Message"],
};

/** What a conditional flow may leave. From anything else BPMN has none, and the editor drops it. */
const DECIDING = ["bpmn:Activity", "bpmn:ExclusiveGateway", "bpmn:InclusiveGateway", "bpmn:ComplexGateway"];

function expression(model: DetailsModel, holder: Moddle, property: string, value: string, others: Record<string, undefined> = {}): Change[] {
  const held = holder.get(property) as Moddle | undefined;
  // The expression kept where there is one: it can say which language it is in
  if (held && value !== "") return [{ target: held, properties: { body: value } }];
  return [{ target: holder, properties: { ...others, [property]: value === "" ? undefined : model.create("bpmn:FormalExpression", { body: value }) } }];
}

const bodyOf = (holder: Moddle, property: string) => ((holder.get(property) as Moddle | undefined)?.get("body") as string | undefined) ?? "";

export function detailFields(object: Moddle): Field[] {
  const fields: Field[] = [];
  if (object.$type === "bpmn:Process") {
    fields.push({ label: "Process name", value: (object.get("name") as string | undefined) ?? "", changes: (_model, value) => [{ target: object, properties: { name: value || undefined } }] });
  }
  const source = object.$type === "bpmn:SequenceFlow" ? object.get("sourceRef") as Moddle | undefined : undefined;
  if (source && DECIDING.some((type) => source.$instanceOf(type))) {
    fields.push({ label: "Condition", value: bodyOf(object, "conditionExpression"), hint: "amount > 1000", changes: (model, value) => expression(model, object, "conditionExpression", value) });
  }
  const definition = object.$instanceOf("bpmn:Event") ? ((object.get("eventDefinitions") as Moddle[] | undefined) ?? [])[0] : undefined;
  for (const holder of [object, definition]) {
    if (holder === undefined) continue;
    const reference = REFERENCES[holder.$type];
    if (reference) {
      const [property, type] = reference;
      const held = holder.get(property) as Moddle | undefined;
      fields.push({
        label: `${type} name`,
        value: (held?.get("name") as string | undefined) ?? "",
        changes: (model, value) => {
          if (value === "") return [{ target: holder, properties: { [property]: undefined } }];
          const all = (model.definitions.get("rootElements") as Moddle[]);
          // One object for a name: events about the same message refer to the same one
          const same = all.find((each) => each.$type === `bpmn:${type}` && each.get("name") === value);
          if (same) return [{ target: holder, properties: { [property]: same } }];
          const made = model.create(`bpmn:${type}`, { id: model.nextId(`${type}_`), name: value });
          return [
            { target: model.definitions, properties: { rootElements: [...all, made] } },
            { target: holder, properties: { [property]: made } },
          ];
        },
      });
    }
    if (holder.$type === "bpmn:TimerEventDefinition") {
      const kinds = { timeDate: ["On date", "2027-01-15T09:00:00Z"], timeDuration: ["After a duration", "PT2H"], timeCycle: ["Repeating", "R3/P1D"] } as const;
      const cleared = { timeDate: undefined, timeDuration: undefined, timeCycle: undefined };
      for (const [property, [label, hint]] of Object.entries(kinds)) {
        // A timer has one of the three: writing one takes the place of another
        fields.push({ label, hint, value: bodyOf(holder, property), changes: (model, value) => expression(model, holder, property, value, value === "" ? {} : cleared) });
      }
    }
    if (holder.$type === "bpmn:ConditionalEventDefinition") {
      fields.push({ label: "Condition", value: bodyOf(holder, "condition"), changes: (model, value) => expression(model, holder, "condition", value) });
    }
  }
  const documentation = ((object.get("documentation") as Moddle[] | undefined) ?? []);
  fields.push({
    label: "Documentation",
    multiline: true,
    value: (documentation[0]?.get("text") as string | undefined) ?? "",
    changes: (model, value) => value !== "" && documentation[0]
      ? [{ target: documentation[0], properties: { text: value } }]
      : [{ target: object, properties: { documentation: value === "" ? documentation.slice(1) : [model.create("bpmn:Documentation", { text: value })] } }],
  });
  return fields;
}

const FIELD = "mt-0.5 w-full rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs text-zinc-900 placeholder:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-400";

const PANEL = "absolute right-2 top-2 z-10 max-h-[calc(100%-1rem)] w-56 overflow-auto rounded border border-zinc-300 bg-white text-xs text-zinc-900 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
const typeName = (object: Moddle) => object.$type.replace("bpmn:", "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** The same, to read: what the chosen element holds, and nothing to fill in. */
export function BpmnInspector({ element, onClose }: { element: DetailedElement; onClose: () => void }) {
  const object = element.businessObject;
  if (!object) return null;
  const held = detailFields(object).filter(({ value }) => value !== "");
  return (
    <section aria-label="Step details" className={PANEL} data-testid="bpmn-inspector">
      <div className="flex items-start gap-1 px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="whitespace-pre-line break-words font-medium">{(object.get("name") as string | undefined) || element.id}</p>
          <p className="text-zinc-500 dark:text-zinc-400">{typeName(object)}</p>
        </div>
        <button type="button" aria-label="Close the details" onClick={onClose} className="rounded px-1 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800">✕</button>
      </div>
      <dl className="flex flex-col gap-2 px-2 pb-2">
        {held.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-zinc-500 dark:text-zinc-400">{label}</dt>
            <dd className="whitespace-pre-line break-words">{value}</dd>
          </div>
        ))}
        {held.length === 0 && <p className="text-zinc-500 dark:text-zinc-400">It holds nothing more than its drawing shows.</p>}
      </dl>
    </section>
  );
}

export function BpmnDetails({ model, element, onPending }: {
  model: DetailsModel;
  element: DetailedElement | null;
  /** Something is typed that the diagram does not hold yet. */
  onPending: (pending: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const owner = element?.labelTarget ?? element;
  const object = owner?.businessObject;
  if (!owner || !object) return null;
  return (
    <div className={PANEL} data-testid="bpmn-details">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-1 px-2 py-1.5 text-left font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800">
        <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        <span className="truncate">Details · {typeName(object)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-2 pb-2">
          {detailFields(object).map(({ label, value, multiline, hint, changes }) => {
            const shared = {
              defaultValue: value,
              placeholder: hint,
              className: FIELD,
              onChange: (event: { currentTarget: { value: string } }) => onPending(event.currentTarget.value !== value),
              onBlur: (event: { currentTarget: { value: string } }) => {
                const typed = event.currentTarget.value.trim();
                onPending(false);
                if (typed !== value.trim()) model.apply(owner, changes(model, typed));
              },
            };
            // Keyed by its value too: an undo shows what it put back
            return (
              <label key={`${owner.id}|${label}|${value}`} className="block text-zinc-600 dark:text-zinc-400">
                {label}
                {multiline
                  ? <textarea rows={4} {...shared} />
                  : <input type="text" {...shared} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />}
              </label>
            );
          })}
          <span className="truncate text-zinc-500 dark:text-zinc-400" title={owner.id}>id: {owner.id}</span>
        </div>
      )}
    </div>
  );
}
