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

/** Comments, CDATA, instructions, end tags and start tags: only a start tag begins with `<` and a name. */
const MARKUP = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/[^>]*>|<(?:[^"'>]|"[^"]*"|'[^']*')*>/g;
const START_TAG = /^<[^!?/]/;

/** Every element under `root`, itself included, in the order their start tags are written. */
const inOrder = (root: Element): Element[] => [root, ...root.getElementsByTagName("*")];

/** The document written out, each start tag as its file had it unless its attributes changed. */
function write(root: Element, tags: Map<Element, string>, spaced: boolean): string {
  const elements = inOrder(root);
  let next = 0;
  return new XMLSerializer().serializeToString(root).replace(MARKUP, (markup) => {
    if (!START_TAG.test(markup)) return markup;
    const own = tags.get(elements[next++]!);
    const empty = markup.endsWith("/>");
    if (own !== undefined && own.endsWith("/>") === empty) return own;
    return empty && spaced ? markup.replace(/\s*\/>$/, " />") : markup;
  });
}

const attributesOf = (element: Element) => [...element.attributes].map(({ name, value }) => `${name}=${value}`).join("\n");

function mergeAttributes(original: Element, before: Element | null, after: Element) {
  for (const attribute of after.attributes) {
    if (attribute.namespaceURI === XMLNS) {
      const prefix = attribute.prefix === null ? null : attribute.localName;
      if (original.lookupNamespaceURI(prefix) !== attribute.value) original.setAttributeNS(XMLNS, attribute.name, attribute.value);
      continue;
    }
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
  // Order is drawing order: a shape brought to the front is written last. Only what the touch-up
  // moved is, since the editor also orders shapes its own way as it reads them
  const moved = movedKeys([...old.keys()], [...wanted.keys()]);
  // The furthest child met so far: what comes next in the edited diagram goes after it
  let previous: Element | null = null;
  for (const [key, child] of wanted) {
    const own = held.get(key);
    if (own !== undefined) {
      merge(own, old.get(key) ?? null, child);
      if (moved.has(key) && previous !== null && !follows(previous, own)) moveAfter(previous, own);
      if (follows(previous, own)) previous = own;
    } else if (!old.has(key)) {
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

  const written = original.slice(prolog.length).match(MARKUP)!.filter((markup) => START_TAG.test(markup));
  const held = inOrder(root).map((element, index) => ({ element, tag: written[index]!, attributes: attributesOf(element) }));
  merge(root, old, edited);
  const tags = new Map(held.filter(({ element, attributes }) => attributesOf(element) === attributes).map(({ element, tag }) => [element, tag]));
  let xml = write(root, tags, /\s\/>/.test(original));
  if (original.includes("\r\n")) xml = xml.replace(/\r?\n/g, "\r\n");
  return prolog + xml + epilog;
}
