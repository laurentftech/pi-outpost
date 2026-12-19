/**
 * Puts an edited BPMN diagram back into the text its file had.
 *
 * `bpmn-js` writes the whole document again: comments go, and every line of a file written by
 * another tool changes. So what the editor wrote before and after the touch-up is compared, and
 * only the difference is applied to the original document. The caller checks the result still
 * reads as the edited diagram.
 */

const XMLNS = "http://www.w3.org/2000/xmlns/";

function parse(xml: string): Element | null {
  const root = new DOMParser().parseFromString(xml, "application/xml");
  return root.getElementsByTagName("parsererror").length > 0 ? null : root.documentElement;
}

/** An element's children, each under a key it keeps across edits: its id, else its text, else its rank. */
function keyed(parent: Element): Map<string, Element> {
  const children = new Map<string, Element>();
  const ranks = new Map<string, number>();
  for (const child of parent.children) {
    const id = child.getAttribute("id");
    const text = child.children.length === 0 ? child.textContent?.trim() : "";
    const name = `${child.namespaceURI}|${child.localName}|${id !== null ? `#${id}` : text ? `=${text}` : ""}`;
    const rank = ranks.get(name) ?? 0;
    ranks.set(name, rank + 1);
    children.set(`${name}|${rank}`, child);
  }
  return children;
}

/** Comments, CDATA, instructions and tags. What lies between them is text. */
const MARKUP = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/[^>]*>|<(?:[^"'>]|"[^"]*"|'[^']*')*>/g;

const attributesOf = (element: Element) => [...element.attributes].map(({ name, value }) => `${name}=${value}`).join("\n");
/** What a node holds of its own, to tell whether it changed. */
const holds = (node: Node) => (node.nodeType === Node.ELEMENT_NODE ? attributesOf(node as Element) : node.nodeValue);

/** Every node under `root`, itself included, as they come in the file. */
function nodesOf(root: Element): Node[] {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ALL);
  const nodes: Node[] = [root];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

/** Each node with the text its file has for it — for an element, its start tag. Null when they do not match one for one. */
function sourceOf(root: Element, text: string): Map<Node, { text: string; held: string | null }> | null {
  const pieces: string[] = [];
  let at = 0;
  for (const { 0: markup, index } of text.matchAll(MARKUP)) {
    if (index > at) pieces.push(text.slice(at, index));
    if (!markup.startsWith("</")) pieces.push(markup);
    at = index + markup.length;
  }
  const nodes = nodesOf(root);
  if (nodes.length !== pieces.length) return null;
  return new Map(nodes.map((node, index) => [node, { text: pieces[index]!, held: holds(node) }]));
}

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const quoted = (text: string) => escaped(text).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;").replace(/\t/g, "&#9;");

/** Writes the document, each piece as its file had it unless it changed. Only what is new is put together here. */
function write(root: Element, source: NonNullable<ReturnType<typeof sourceOf>>, close: string): string {
  function name(element: Element): { name: string; declared: string } {
    const { namespaceURI, localName, prefix } = element;
    if (source.has(element)) return { name: element.nodeName, declared: "" };
    // By the prefix this file gives the namespace, which need not be the editor's
    if (element.parentElement!.isDefaultNamespace(namespaceURI)) return { name: localName, declared: "" };
    const own = element.parentElement!.lookupPrefix(namespaceURI);
    if (own !== null) return { name: `${own}:${localName}`, declared: "" };
    return { name: element.nodeName, declared: ` xmlns${prefix ? `:${prefix}` : ""}="${quoted(namespaceURI ?? "")}"` };
  }
  function attribute(element: Element, { namespaceURI, localName, name: written, value, prefix }: Attr): string {
    if (namespaceURI === null || namespaceURI === XMLNS || prefix === "xml") return ` ${written}="${quoted(value)}"`;
    const own = element.lookupPrefix(namespaceURI);
    return own !== null ? ` ${own}:${localName}="${quoted(value)}"` : ` xmlns:${prefix}="${quoted(namespaceURI)}" ${written}="${quoted(value)}"`;
  }
  function node(current: Node): string {
    const own = source.get(current);
    const same = own !== undefined && own.held === holds(current) ? own.text : undefined;
    if (current.nodeType !== Node.ELEMENT_NODE) return same ?? escaped(current.nodeValue ?? "");
    const element = current as Element;
    const inside = [...element.childNodes].map(node).join("");
    const { name: tag, declared } = name(element);
    if (same !== undefined && (inside === "" || !same.endsWith("/>"))) return same.endsWith("/>") ? same : `${same}${inside}</${tag}>`;
    const start = `<${tag}${declared}${[...element.attributes].map((each) => attribute(element, each)).join("")}`;
    // A tag written in two halves stays so, as `<a></a>`
    return inside === "" && !(own !== undefined && !own.text.endsWith("/>")) ? `${start}${close}` : `${start}>${inside}</${tag}>`;
  }
  return node(root);
}

function mergeAttributes(original: Element, before: Element | null, after: Element) {
  for (const attribute of after.attributes) {
    // The editor names namespaces its own way; what is new finds the file's prefix as it is written
    if (attribute.namespaceURI === XMLNS) continue;
    if (before?.getAttributeNS(attribute.namespaceURI, attribute.localName) === attribute.value) continue;
    const held = original.getAttributeNodeNS(attribute.namespaceURI, attribute.localName);
    if (held) held.value = attribute.value;
    else original.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
  }
  for (const attribute of before?.attributes ?? []) {
    if (attribute.namespaceURI !== XMLNS && !after.hasAttributeNS(attribute.namespaceURI, attribute.localName)) {
      original.removeAttributeNS(attribute.namespaceURI, attribute.localName);
    }
  }
}

function blank(node: Node | null): node is Text {
  return node !== null && node.nodeType === Node.TEXT_NODE && node.nodeValue!.trim() === "";
}

/** The line break and indentation a new child of `parent` goes after. */
function indentation(parent: Element): string {
  const beside = parent.firstElementChild?.previousSibling ?? null;
  if (blank(beside)) return beside.data.slice(Math.max(0, beside.data.lastIndexOf("\n")));
  const own = parent.previousSibling;
  return blank(own) ? `${own.data.slice(Math.max(0, own.data.lastIndexOf("\n")))}  ` : "";
}

function insert(parent: Element, previous: Element | null, added: Element): Element {
  const node = parent.ownerDocument.importNode(added, true);
  const space = indentation(parent);
  const first = parent.firstElementChild;
  if (previous !== null) previous.after(space, node);
  else if (first !== null) first.before(node, space);
  else parent.append(space, node, space.replace(/ {2}$/, ""));
  return node;
}

/** `child` with the line break before it, put right after `previous`. */
function moveAfter(previous: Element, child: Element) {
  const space = child.previousSibling;
  if (blank(space)) previous.after(space, child);
  else previous.after(child);
}

/** The keys of `after` that changed place among those of `before`: all but the longest run still in order. */
function movedKeys(before: string[], after: string[]): Set<string> {
  const rank = new Map(before.map((key, index) => [key, index]));
  const common = after.filter((key) => rank.has(key));
  if (common.every((key, index) => index === 0 || rank.get(common[index - 1]!)! < rank.get(key)!)) return new Set();
  const length: number[] = [];
  const from: number[] = [];
  let best = 0;
  common.forEach((key, index) => {
    length[index] = 1;
    from[index] = -1;
    for (let earlier = 0; earlier < index; earlier += 1) {
      if (rank.get(common[earlier]!)! < rank.get(key)! && length[earlier]! + 1 > length[index]!) {
        length[index] = length[earlier]! + 1;
        from[index] = earlier;
      }
    }
    if (length[index]! > length[best]!) best = index;
  });
  const moved = new Set(common);
  for (let index = best; index !== -1; index = from[index]!) moved.delete(common[index]!);
  return moved;
}

const follows = (previous: Element | null, element: Element) =>
  previous === null || (previous.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

function merge(original: Element, before: Element | null, after: Element) {
  mergeAttributes(original, before, after);
  if (original.children.length === 0 && after.children.length === 0) {
    if (before?.textContent !== after.textContent) original.textContent = after.textContent;
    return;
  }
  const held = keyed(original);
  const old = before === null ? new Map<string, Element>() : keyed(before);
  const wanted = keyed(after);
  for (const [key, child] of held) {
    if (wanted.has(key) || !old.has(key)) continue;
    if (blank(child.previousSibling)) child.previousSibling.remove();
    child.remove();
  }
  // In a plane, order is drawing order: a shape brought to the front is written last. Only what the
  // touch-up moved is, since the editor also orders shapes its own way as it reads them. Elsewhere
  // order means nothing, and the editor writes a step it merely moved after all the others
  const moved = original.localName === "BPMNPlane" ? movedKeys([...old.keys()], [...wanted.keys()]) : new Set<string>();
  // The furthest child met so far: what comes next in the edited diagram goes after it
  let previous: Element | null = null;
  for (const [key, child] of wanted) {
    const own = held.get(key);
    if (own !== undefined) {
      merge(own, old.get(key) ?? null, child);
      if (moved.has(key) && previous !== null && !follows(previous, own)) moveAfter(previous, own);
      if (follows(previous, own)) previous = own;
    } else if (!old.get(key)?.isEqualNode(child)) {
      // New, or added by the editor as it read the file and changed since
      previous = insert(original, previous, child);
    }
  }
}

/**
 * `original` with the changes between `before` and `after`, both written by the editor. Null when
 * the original cannot be edited this way (a document type declaration, XML that does not parse).
 */
export function keepBpmnText(original: string, before: string, after: string): string | null {
  const root = parse(original);
  const old = parse(before);
  const edited = parse(after);
  if (root === null || old === null || edited === null) return null;
  // The declaration and whatever surrounds the root element are kept as they are
  const prolog = /^\uFEFF?(?:\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)*/.exec(original)![0];
  const end = original.lastIndexOf(`</${root.nodeName}`);
  if (!original.startsWith(`<${root.nodeName}`, prolog.length) || end === -1) return null;
  const epilog = original.slice(original.indexOf(">", end) + 1);

  const source = sourceOf(root, original.slice(prolog.length, original.indexOf(">", end) + 1));
  if (source === null) return null;
  merge(root, old, edited);
  let xml = write(root, source, /\s\/>/.test(original) ? " />" : "/>");
  if (original.includes("\r\n")) xml = xml.replace(/\r?\n/g, "\r\n");
  // Written as UTF-8: a declaration of another encoding would have other tools misread the accents
  const declared = [...(xml + epilog)].some((char) => char > "\u007F")
    ? prolog.replace(/^(\uFEFF?<\?xml[^>]*?\bencoding\s*=\s*)(["'])(?!utf-8\2)[^"']*\2/i, "$1$2UTF-8$2")
    : prolog;
  return declared + xml + epilog;
}

/** What a diagram says, one fact at a time: each element and where it is, each attribute, each text. */
function facts(xml: string): Map<string, number> {
  const said = new Map<string, number>();
  const say = (fact: string) => said.set(fact, (said.get(fact) ?? 0) + 1);
  function visit(element: Element, place: string, rank: number) {
    const id = element.getAttribute("id");
    // Waypoints are the one list whose order says something and whose items have no name
    const here = `${place}/${element.localName}${id !== null ? `#${id}` : element.localName === "waypoint" ? `[${rank}]` : ""}`;
    say(here);
    for (const { name, value } of element.attributes) if (!name.startsWith("xmlns")) say(`${here}@${name}=${value}`);
    if (element.children.length === 0 && element.textContent) say(`${here}=${element.textContent}`);
    // An element that has an id is found by it, wherever its ancestors are listed
    [...element.children].forEach((child, index) => visit(child, id !== null ? `#${id}` : here, index));
  }
  const root = parse(xml);
  if (root !== null) visit(root, "", 0);
  return said;
}

/** The facts of `a` that `b` lacks. */
function missing(a: Map<string, number>, b: Map<string, number>): Map<string, number> {
  return new Map([...a].map(([fact, count]) => [fact, count - (b.get(fact) ?? 0)] as const).filter(([, count]) => count > 0));
}

/**
 * Whether `kept` says what the edited diagram does, given all four written the same way. The
 * editor already reads some files differently from what they hold — it adds a marker, drops a
 * drawing it has no place for — and those differences alone may remain: they are not edits.
 */
export function saysTheSame({ original, before, after, kept }: Record<"original" | "before" | "after" | "kept", string>): boolean {
  const [file, read, edited, result] = [original, before, after, kept].map(facts) as [Map<string, number>, Map<string, number>, Map<string, number>, Map<string, number>];
  const within = (some: Map<string, number>, all: Map<string, number>) => [...some].every(([fact, count]) => (all.get(fact) ?? 0) >= count);
  return within(missing(result, edited), missing(file, read)) && within(missing(edited, result), missing(read, file));
}

/** Whether the editor's own text of the file leaves out something the file holds. */
export function leavesOut(original: string, before: string): boolean {
  return missing(facts(original), facts(before)).size > 0;
}
