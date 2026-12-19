/**
 * Edits a process drawn beside a pool without a pool of its own, as a module of the `bpmn-js`
 * modeller. The library takes the collaboration for the parent of such steps, which can hold
 * none, and fails in the middle of adding one, linking two or changing a type. They go in their
 * process.
 */
interface ModdleObject { $type: string; $parent?: ModdleObject; $instanceOf(type: string): boolean; get(name: string): unknown }
interface Shape { parent?: Shape; businessObject?: ModdleObject; order?: { level: number } }
interface OrderingProvider { getOrdering(element: Shape, parent?: Shape | null): unknown }
interface BpmnUpdater { updateSemanticParent(step: ModdleObject, parent?: ModdleObject | null, ...rest: unknown[]): void }

/** The one process no pool shows; with several, nothing says which is meant. */
function looseProcess(collaboration: ModdleObject): ModdleObject | undefined {
  const shown = new Set((collaboration.get("participants") as ModdleObject[]).map((pool) => pool.get("processRef")));
  const loose = (collaboration.$parent?.get("rootElements") as ModdleObject[] | undefined ?? [])
    .filter((each) => each.$type === "bpmn:Process" && !shown.has(each));
  return loose.length === 1 ? loose[0] : undefined;
}

/** Above the steps, where the library puts every arrow. */
const ARROWS = { level: 9 };

function editLooseProcess(bpmnUpdater: BpmnUpdater, bpmnOrderingProvider: OrderingProvider) {
  const update = bpmnUpdater.updateSemanticParent;
  bpmnUpdater.updateSemanticParent = function (step, parent, ...rest) {
    const inside = parent?.$type === "bpmn:Collaboration" && step.$instanceOf("bpmn:FlowElement") ? looseProcess(parent) ?? parent : parent;
    update.call(this, step, inside, ...rest);
  };
  const ordering = bpmnOrderingProvider.getOrdering;
  bpmnOrderingProvider.getOrdering = (element, parent) => {
    // It looks for the pool or process an arrow is drawn in: here that is the collaboration itself
    if (element.businessObject?.$type !== "bpmn:SequenceFlow" || parent?.businessObject?.$type !== "bpmn:Collaboration") return ordering(element, parent);
    element.order = ARROWS;
    try {
      return ordering(element, parent);
    } finally {
      delete element.order;
    }
  };
}
editLooseProcess.$inject = ["bpmnUpdater", "bpmnOrderingProvider"];

export const looseProcessEditing = { __init__: [editLooseProcess] };
