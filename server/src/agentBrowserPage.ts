/**
 * A page as text, for a model: its headings, controls and texts from the accessibility tree, then what
 * answers a click without saying so — the `<div>`s a game is often made of, which that tree does not show
 * as controls. Each thing to act on has a reference, kept as long as the page is.
 */
import type { Json } from "./agentBrowserProcess.ts";

const CONTROLS = new Set(["button", "link", "textbox", "searchbox", "checkbox", "radio", "combobox", "listbox", "option", "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "switch", "slider", "spinbutton", "gridcell", "Date", "DateTime", "InputTime", "ColorWell"]);
const STATES = new Set(["checked", "disabled", "expanded", "selected", "pressed", "focused"]);
const MAX_TEXT = 14_000;
const MAX_LOOSE = 260;

export type Cdp = (method: string, params?: Json) => Promise<Json>;

export class PageReader {
  private readonly nodes = new Map<string, number>();
  private readonly names = new Map<number, string>();

  constructor(private readonly cdp: Cdp) {}

  /** The node a reference stands for, if one was ever given. */
  node(ref: string): number | undefined {
    return this.nodes.get(ref);
  }

  private ref(backendNodeId: number): string {
    let ref = this.names.get(backendNodeId);
    if (ref === undefined) {
      ref = `e${this.names.size + 1}`;
      this.names.set(backendNodeId, ref);
      this.nodes.set(ref, backendNodeId);
    }
    return ref;
  }

  async text(): Promise<string> {
    const [{ frameTree }, snapshot] = await Promise.all([this.cdp("Page.getFrameTree"), this.cdp("DOMSnapshot.captureSnapshot", { computedStyles: ["cursor"] })]);
    const listed = new Set<number>();
    const lines: string[] = [];
    const passwords = passwordFields(snapshot);
    const read = async (tree: Json, depth: number) => {
      const { nodes } = await this.cdp("Accessibility.getFullAXTree", { frameId: tree.frame.id });
      this.describe(nodes, depth, listed, passwords, lines);
      for (const child of tree.childFrames ?? []) {
        lines.push(`${"  ".repeat(depth)}frame "${child.frame.name || child.frame.url}"`);
        // A frame the browser keeps apart (refused, or gone since) has no tree to give.
        await read(child, depth + 1).catch(() => {});
      }
    };
    await read(frameTree, 0);
    let text = lines.join("\n");
    const loose = this.loose(snapshot, listed);
    if (loose.length > 0) {
      text += `\n\nOther things that answer a click (coordinates in the page):\n${loose.slice(0, MAX_LOOSE).join("\n")}`;
      if (loose.length > MAX_LOOSE) text += `\n… and ${loose.length - MAX_LOOSE} more`;
    }
    return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… cut: the page is longer` : text;
  }

  private describe(nodes: Json[], depth: number, listed: Set<number>, passwords: Set<number>, lines: string[]): void {
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const walk = (node: Json | undefined, at: number, parentName: string) => {
      if (!node) return;
      const role = String(node.role?.value ?? "generic");
      const name = String(node.name?.value ?? "").replace(/\s+/g, " ").trim();
      const backend = node.backendDOMNodeId as number | undefined;
      // Unseen is not empty: the browser gives dots, whose number tells the length. Said, not shown.
      const password = backend !== undefined && passwords.has(backend);
      const silent = node.ignored || role === "generic" || role === "none" || role === "InlineTextBox" || role === "LineBreak";
      const repeated = role === "StaticText" && (!name || parentName.includes(name));
      let inner = at;
      if (!silent && !repeated) {
        const control = CONTROLS.has(role) && backend !== undefined;
        const states = (node.properties ?? [])
          .filter((entry: Json) => STATES.has(entry.name) && entry.value.value !== false && entry.value.value !== "false")
          .map((entry: Json) => (entry.value.value === true ? entry.name : `${entry.name}=${entry.value.value}`));
        const given = node.value?.value;
        const value = given === undefined || given === "" ? "" : password ? " value=(a password, not shown)" : ` value=${JSON.stringify(given)}`;
        if (control) listed.add(backend);
        lines.push(
          `${"  ".repeat(at)}${role === "StaticText" ? "text" : role}${name ? ` ${JSON.stringify(name)}` : ""}${value}${states.length > 0 ? ` (${states.join(", ")})` : ""}${control ? ` [${this.ref(backend)}]` : ""}`,
        );
        inner = at + 1;
      }
      if (password) return;
      for (const id of node.childIds ?? []) walk(byId.get(id), inner, silent ? parentName : name);
    };
    walk(nodes.find((node) => !node.parentId), depth, "");
  }

  private loose({ documents, strings }: Json, listed: Set<number>): string[] {
    const found: string[] = [];
    const page = documents[0] as Json | undefined;
    if (!page) return found;
    const { nodes, layout } = page;
    const clickable = new Set<number>(nodes.isClickable?.index ?? []);
    const layoutOf = new Map<number, number>(layout.nodeIndex.map((node: number, at: number) => [node, at]));
    const textOf = new Map<number, string>();
    layout.nodeIndex.forEach((node: number, at: number) => {
      const said = layout.text[at] >= 0 ? strings[layout.text[at]] : "";
      const parent = nodes.parentIndex[node];
      if (said) textOf.set(parent, (textOf.get(parent) ?? "") + said);
    });
    const hand = (at: number | undefined) => at !== undefined && strings[layout.styles[at]?.[0]] === "pointer";
    layout.nodeIndex.forEach((node: number, at: number) => {
      if (nodes.nodeType[node] !== 1) return;
      const tag = String(strings[nodes.nodeName[node]]).toLowerCase();
      const backend = nodes.backendNodeId[node] as number;
      if (listed.has(backend) || /^(html|body|label)$/.test(tag)) return;
      // Inside a control already listed, the control is what to click.
      for (let up = nodes.parentIndex[node]; up >= 0; up = nodes.parentIndex[up]) if (listed.has(nodes.backendNodeId[up])) return;
      if (!clickable.has(node) && !(hand(at) && !hand(layoutOf.get(nodes.parentIndex[node])))) return;
      const [x, y, width, height] = layout.bounds[at];
      if (width < 4 || height < 4) return;
      const attributes = nodes.attributes[node] as number[];
      const attribute = (name: string) => {
        for (let i = 0; i < attributes.length; i += 2) if (strings[attributes[i]] === name) return String(strings[attributes[i + 1]]);
        return "";
      };
      const id = attribute("id");
      const classes = attribute("class").trim().split(/\s+/).filter(Boolean);
      const text = (textOf.get(node) ?? "").trim();
      found.push(`${tag}${id && `#${id}`}${classes.map((name) => `.${name}`).join("")}${text && ` ${JSON.stringify(text.slice(0, 40))}`} at ${Math.round(x + width / 2)},${Math.round(y + height / 2)} [${this.ref(backend)}]`);
    });
    return found;
  }

  /** What a person would call this element: the nearest control's role and name, else the element. */
  async nameOf(backendNodeId: number): Promise<string> {
    try {
      const { nodes } = await this.cdp("Accessibility.getPartialAXTree", { backendNodeId, fetchRelatives: true });
      const control = (nodes as Json[]).find((node) => !node.ignored && CONTROLS.has(node.role?.value));
      if (control?.name?.value) return `${control.role.value} ${JSON.stringify(control.name.value)}`;
      const { object } = await this.cdp("DOM.resolveNode", { backendNodeId });
      const { result } = await this.cdp("Runtime.callFunctionOn", {
        objectId: object.objectId,
        returnByValue: true,
        functionDeclaration: `function(){const e=this.nodeType===1?this:this.parentElement;const peers=e.parentElement?[...e.parentElement.children]:[e];
          return '<'+e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+[...e.classList].map(c=>'.'+c).join('')+'>'+(peers.length>1?' number '+(peers.indexOf(e)+1)+' of '+peers.length:'')}`,
      });
      return String(result.value);
    } catch {
      return "the page";
    }
  }

  async nameAt(x: number, y: number): Promise<string> {
    try {
      return await this.nameOf((await this.cdp("DOM.getNodeForLocation", { x: Math.round(x), y: Math.round(y) })).backendNodeId);
    } catch {
      return `the page at ${Math.round(x)}, ${Math.round(y)}`;
    }
  }
}

/** The page's password fields, in every document of it. */
function passwordFields({ documents, strings }: Json): Set<number> {
  const found = new Set<number>();
  for (const { nodes } of documents as Json[]) {
    (nodes.attributes as number[][]).forEach((attributes, node) => {
      if (String(strings[nodes.nodeName[node]]).toUpperCase() !== "INPUT") return;
      for (let i = 0; i < attributes.length; i += 2)
        if (strings[attributes[i]!] === "type" && String(strings[attributes[i + 1]!]).toLowerCase() === "password") found.add(nodes.backendNodeId[node]);
    });
  }
  return found;
}
