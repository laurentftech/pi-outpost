/**
 * Boxes placed in layers along their links, by dagre: what arranging a draw.io or a BPMN
 * diagram starts from. Pure and deterministic, centres and points in the caller's units.
 */
import dagre from "@dagrejs/dagre";

export type FlowDirection = "right" | "down";

export interface LayeredInput {
  nodes: Array<{ id: string; width: number; height: number }>;
  /** `width` and `height`: the room its label needs. */
  links: Array<{ id: string; from: string; to: string; width?: number; height?: number }>;
  direction: FlowDirection;
  nodeGap?: number;
  layerGap?: number;
  linkGap?: number;
}

export interface LayeredResult {
  /** Centres. */
  nodes: Map<string, { x: number; y: number }>;
  /** Where dagre reserved room for each link, from its start to its end. */
  links: Map<string, Array<{ x: number; y: number }>>;
}

export function layeredLayout(input: LayeredInput): LayeredResult {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: input.direction === "right" ? "LR" : "TB", nodesep: input.nodeGap ?? 50, ranksep: input.layerGap ?? 60, edgesep: input.linkGap ?? 20 });
  for (const node of input.nodes) graph.setNode(node.id, { width: node.width, height: node.height });
  for (const link of input.links) graph.setEdge(link.from, link.to, { width: link.width ?? 0, height: link.height ?? 0, labelpos: "c" }, link.id);
  dagre.layout(graph);
  const nodes = new Map(input.nodes.map(({ id }) => {
    const { x, y } = graph.node(id) as { x: number; y: number };
    return [id, { x, y }];
  }));
  const links = new Map(input.links.map((link) => {
    const { points } = graph.edge(link.from, link.to, link.id) as { points?: Array<{ x: number; y: number }> };
    return [link.id, (points ?? []).map(({ x, y }) => ({ x, y }))];
  }));
  return { nodes, links };
}
