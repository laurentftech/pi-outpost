/**
 * Keeps a step's data when its type changes, as a module of the `bpmn-js` modeller.
 *
 * The library makes a new step and copies into it what the old one held, but its inputs and
 * outputs come out without their ids, as those are taken by the step being replaced: the data
 * associations, which name them, then point at nothing. It also gives every data association
 * it reattaches an input of its own making, in place of the one the file names, even when the
 * reattaching is undone.
 */
import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor";

interface ModdleObject { $type: string; name?: string; get(name: string): unknown }
interface Association extends ModdleObject { targetRef?: ModdleObject | null }
interface Connection { businessObject: Association; target?: { businessObject: ModdleObject } | null }
interface BpmnReplace { replaceElement(...args: unknown[]): unknown }
type EventBus = ConstructorParameters<typeof CommandInterceptor>[0];

/** What other parts of the file name by id. The new step takes these as they are: the old one is gone. */
const KEPT = new Set(["ioSpecification", "loopCharacteristics", "properties", "dataInputs", "dataOutputs", "inputSet", "outputSet"]);

/** The input the library makes up for a data association (`DataInputAssociationBehavior`). */
const MADE_UP = "__targetRef_placeholder";

const REATTACHED = ["connection.create", "connection.delete", "connection.move", "connection.reconnect"];

const listOf = (holder: ModdleObject | undefined, name: string) => (holder?.get(name) as ModdleObject[] | undefined) ?? [];

/** Everything of a step that a data association can fill. */
const inputsOf = (step: ModdleObject) => [
  ...listOf(step.get("ioSpecification") as ModdleObject | undefined, "dataInputs"),
  ...listOf(step, "dataInputs"),
  ...listOf(step, "properties"),
];

class KeepDataLinks extends CommandInterceptor {
  static $inject = ["eventBus", "bpmnReplace"];

  constructor(eventBus: EventBus, bpmnReplace: BpmnReplace) {
    super(eventBus);

    let replacing = false;
    const replaceElement = bpmnReplace.replaceElement;
    bpmnReplace.replaceElement = (...args) => {
      replacing = true;
      try {
        return replaceElement(...args);
      } finally {
        replacing = false;
      }
    };
    // Copying and pasting a step asks the same question: there the two live on, each with its own
    eventBus.on("moddleCopy.canCopyProperty", ({ propertyName, property }: { propertyName?: string; property?: unknown }) => {
      if (!replacing || property === undefined || !KEPT.has(propertyName ?? "")) return undefined;
      return Array.isArray(property) ? [...property] : property;
    });

    /** The input the file gives each association, seen before the library replaces it. */
    const named = new WeakMap<Association, ModdleObject>();
    const before = ({ context: { connection } }: { context: { connection: Connection } }) => {
      const association = connection.businessObject;
      const input = association.$type === "bpmn:DataInputAssociation" ? association.targetRef : null;
      if (input && input.name !== MADE_UP) named.set(association, input);
    };
    const after = ({ context: { connection } }: { context: { connection: Connection } }) => {
      const input = named.get(connection.businessObject);
      const step = connection.target?.businessObject;
      if (input === undefined || step === undefined || !inputsOf(step).includes(input)) return;
      connection.businessObject.targetRef = input;
      const properties = listOf(step, "properties");
      const unused = properties.findIndex((property) => property.name === MADE_UP
        && !listOf(step, "dataInputAssociations").some((each) => (each as Association).targetRef === property));
      if (unused !== -1) properties.splice(unused, 1);
    };
    this.executed(REATTACHED, 2000, before);
    this.reverted(REATTACHED, 2000, before);
    this.executed(REATTACHED, 500, after);
    this.reverted(REATTACHED, 500, after);
  }
}

export const keepDataLinks = { __init__: ["keepDataLinks"], keepDataLinks: ["type", KeepDataLinks] };
