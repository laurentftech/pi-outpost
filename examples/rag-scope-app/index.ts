/**
 * An extension app: the reader widens or narrows by hand what a GraphRAG searches.
 *
 * `rag_scope` draws `page.html` in the conversation. The page calls back into this file
 * (`search`, `preview`, `apply`): those names are this example's own, pi-outpost knows none of them.
 * The scope applied there is then what the agent's `rag_search` is held to.
 *
 * The corpus is a constant here; replace `CORPUS` and `LINKS` with calls to your own server.
 */
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

interface Doc {
  id: string;
  title: string;
  source: string;
  text: string;
}

const CORPUS: Doc[] = [
  { id: "REQ-1", title: "Braking distance", source: "Requirements", text: "The vehicle shall stop within 40 m from 100 km/h." },
  { id: "REQ-2", title: "Pedal effort", source: "Requirements", text: "Pedal effort shall stay under 500 N." },
  { id: "REQ-3", title: "Fail-safe braking", source: "Requirements", text: "One circuit failing shall leave half the braking." },
  { id: "DES-1", title: "Hydraulic circuit", source: "Design", text: "Two independent circuits feed the calipers." },
  { id: "DES-2", title: "Master cylinder", source: "Design", text: "A tandem master cylinder separates the circuits." },
  { id: "DES-3", title: "Caliper", source: "Design", text: "Four-piston calipers at the front axle." },
  { id: "DES-4", title: "ABS controller", source: "Design", text: "The controller modulates pressure per wheel." },
  { id: "TST-1", title: "Dry stop test", source: "Tests", text: "Measured 38.2 m from 100 km/h on dry asphalt." },
  { id: "TST-2", title: "Circuit loss test", source: "Tests", text: "With one circuit open, 54 % of the braking remained." },
  { id: "TST-3", title: "Wet stop test", source: "Tests", text: "Measured 47.9 m from 100 km/h on wet asphalt." },
  { id: "SUP-1", title: "Pad supplier", source: "Suppliers", text: "Pads are supplied to grade FF." },
  { id: "SUP-2", title: "Sensor supplier", source: "Suppliers", text: "Wheel-speed sensors, 48 teeth." },
];
const LINKS: [string, string][] = [
  ["REQ-1", "DES-3"], ["REQ-1", "TST-1"], ["REQ-1", "TST-3"], ["REQ-2", "DES-2"], ["REQ-3", "DES-1"], ["REQ-3", "TST-2"],
  ["DES-1", "DES-2"], ["DES-1", "DES-3"], ["DES-3", "SUP-1"], ["DES-4", "DES-1"], ["DES-4", "SUP-2"], ["TST-3", "DES-4"],
];
const MAX_DEPTH = 4;

interface Scope {
  seeds: string[];
  depth: number;
}

const brief = ({ id, title, source }: Doc) => ({ id, title, source });

/** The documents within `depth` links of the seeds, each with its distance. */
function reach({ seeds, depth }: Scope): Map<string, number> {
  const distance = new Map(seeds.map((id) => [id, 0]));
  let frontier = seeds;
  for (let step = 1; step <= depth; step += 1) {
    const next: string[] = [];
    for (const [a, b] of LINKS) {
      for (const [from, to] of [[a, b], [b, a]]) {
        if (frontier.includes(from) && !distance.has(to)) {
          distance.set(to, step);
          next.push(to);
        }
      }
    }
    frontier = next;
  }
  return distance;
}

/** What the page sends is input like any other: unknown ids and wild depths are dropped here. */
function scopeFrom(args: Record<string, unknown>): Scope {
  const known = new Set(CORPUS.map((doc) => doc.id));
  const seeds = Array.isArray(args.seeds) ? [...new Set(args.seeds.filter((id): id is string => typeof id === "string" && known.has(id)))] : [];
  const depth = Math.min(MAX_DEPTH, Math.max(0, Math.trunc(Number(args.depth)) || 0));
  return { seeds, depth };
}

function graphOf(scope: Scope) {
  const distance = reach(scope);
  return {
    nodes: CORPUS.filter((doc) => distance.has(doc.id)).map((doc) => ({ ...brief(doc), distance: distance.get(doc.id) })),
    links: LINKS.filter(([a, b]) => distance.has(a) && distance.has(b)),
  };
}

export default function ragScopeApp(pi: ExtensionAPI): void {
  /** No seed: the whole corpus. */
  let scope: Scope = { seeds: [], depth: 1 };
  // Kept in the session: reopened, it searches what it searched before.
  pi.on("session_start", (_event, ctx) => {
    const kept = ctx.sessionManager.getBranch().findLast((entry) => entry.type === "custom" && entry.customType === "rag-scope");
    scope = scopeFrom((kept as { data?: Record<string, unknown> } | undefined)?.data ?? { depth: 1 });
    registration.result?.app?.push(state());
  });
  const state = () => ({ applied: scope, sources: [...new Set(CORPUS.map((doc) => doc.source))], maxDepth: MAX_DEPTH, total: CORPUS.length });
  const said = () => (scope.seeds.length === 0 ? `all ${CORPUS.length} documents` : `${reach(scope).size} of ${CORPUS.length} documents (${scope.seeds.join(", ")}, depth ${scope.depth})`);

  const registration = {
    id: "rag-scope",
    html: () => readFileSync(new URL("./page.html", import.meta.url), "utf8"),
    onCall: ({ name, args }: { name: string; args: Record<string, unknown> }) => {
      if (name === "search") {
        const words = String(args.query ?? "").toLowerCase();
        return { docs: CORPUS.filter((doc) => doc.source === args.source && `${doc.id} ${doc.title} ${doc.text}`.toLowerCase().includes(words)).map(brief) };
      }
      if (name === "state") return state();
      if (name === "preview") return graphOf(scopeFrom(args));
      if (name === "apply") {
        scope = scopeFrom(args);
        pi.appendEntry("rag-scope", scope);
        // Every open page of this app shows the scope in force, not only the one that set it.
        registration.result?.app?.push(state());
        return { said: said() };
      }
      throw new Error(`Unknown call: ${name}`);
    },
    result: undefined as { ok: boolean; app?: { push(data: unknown): void } } | undefined,
  };
  // Nobody answers this in the pi terminal: the tools below then work as text.
  pi.events.emit("pi-outpost:app-register:v1", registration);

  pi.registerTool({
    name: "rag_scope",
    label: "RAG scope",
    description: "Show the user an interactive view to choose which documents rag_search covers. Use it when the user wants to see, narrow or widen the search scope.",
    parameters: Type.Object({}),
    execute: async () => ({
      content: [{ type: "text", text: `The scope view is shown. Current scope: ${said()}.` }],
      details: { outpostApp: { id: "rag-scope", data: {} } },
    }),
  });
  pi.registerTool({
    name: "rag_search",
    label: "RAG search",
    description: "Search the documents in the scope the user chose.",
    parameters: Type.Object({ query: Type.String() }),
    execute: async (_id, { query }) => {
      const inScope = scope.seeds.length === 0 ? undefined : reach(scope);
      const words = query.toLowerCase().split(/\W+/).filter((word) => word.length > 2);
      const found = CORPUS.filter((doc) => (!inScope || inScope.has(doc.id)) && words.some((word) => `${doc.title} ${doc.text}`.toLowerCase().includes(word)));
      return {
        content: [{ type: "text", text: `Searched ${said()}.\n${found.map((doc) => `${doc.id} ${doc.title}: ${doc.text}`).join("\n") || "Nothing found."}` }],
        details: {},
      };
    },
  });
}
