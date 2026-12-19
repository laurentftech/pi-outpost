import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { keepBpmnText } from "./bpmnKeepText";

const EXAMPLE = readFileSync(path.join(import.meta.dirname, "../../../skills/bpmn/example.bpmn"), "utf8").replace(/\r\n/g, "\n");

/** What an editor writes: the document again, comments gone and laid out its own way. */
function rewritten(xml: string): string {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const comments = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];
  while (comments.nextNode()) found.push(comments.currentNode);
  for (const comment of found) comment.parentNode!.removeChild(comment);
  return new XMLSerializer().serializeToString(document.documentElement).replace(/\n\s*/g, " ").replace(/ \/>/g, "/>");
}

/** The lines of `after` that are not in `before`, and those gone. */
function changedLines(before: string, after: string) {
  const a = before.split("\n");
  const b = after.split("\n");
  return { added: b.filter((line) => !a.includes(line)), removed: a.filter((line) => !b.includes(line)) };
}

const COMMENTED = EXAMPLE
  .replace("<bpmndi:BPMNDiagram", "<!-- drawn by hand: a > b, <x/> -->\n  <bpmndi:BPMNDiagram")
  .replace(/$/, "<!-- the end -->\n");

describe("keepBpmnText", () => {
  it("gives the original back when nothing was edited", () => {
    expect(keepBpmnText(COMMENTED, rewritten(COMMENTED), rewritten(COMMENTED))).toBe(COMMENTED);
  });

  it("BpmnSavingKeepsTheRestOfTheFile: a moved shape changes its line alone", () => {
    const edited = rewritten(COMMENTED).replace('x="240" y="140"', 'x="260" y="150"');
    const kept = keepBpmnText(COMMENTED, rewritten(COMMENTED), edited)!;
    const { added, removed } = changedLines(COMMENTED, kept);
    expect(added).toEqual([expect.stringContaining('<dc:Bounds x="260" y="150" width="120" height="80" />')]);
    expect(removed).toHaveLength(1);
  });

  it("keeps CRLF line ends, the declaration and a byte order mark", () => {
    const original = `\uFEFF${COMMENTED.replace(/\n/g, "\r\n")}`;
    const kept = keepBpmnText(original, rewritten(COMMENTED), rewritten(COMMENTED).replace('x="240" y="140"', 'x="1" y="2"'))!;
    expect(kept.replace('x="1" y="2"', 'x="240" y="140"')).toBe(original);
  });

  it("adds and removes elements in place, indented like their neighbours", () => {
    const before = rewritten(EXAMPLE);
    const edited = before
      .replace('<di:waypoint x="136" y="178"/>', '<di:waypoint x="136" y="178"/><di:waypoint x="180" y="178"/>')
      .replace(/<bpmndi:BPMNEdge id="Edge_Done"[\s\S]*?<\/bpmndi:BPMNEdge>/, "");
    const kept = keepBpmnText(EXAMPLE, before, edited)!;
    expect(kept).not.toContain("Edge_Done");
    const { added } = changedLines(EXAMPLE, kept);
    expect(added).toEqual(['        <di:waypoint x="180" y="178" />']);
    expect(kept).not.toMatch(/\n\s*\n/);
  });

  it("moves a shape brought to the front, and it alone", () => {
    const before = rewritten(COMMENTED);
    const block = /<bpmndi:BPMNShape id="Shape_Review"[\s\S]*?<\/bpmndi:BPMNShape> /.exec(before)![0];
    const edited = before.replace(block, "").replace('<bpmndi:BPMNEdge id="Edge_Review"', `${block}<bpmndi:BPMNEdge id="Edge_Review"`);
    const kept = keepBpmnText(COMMENTED, before, edited)!;
    const own = /\n *<bpmndi:BPMNShape id="Shape_Review"[\s\S]*?<\/bpmndi:BPMNShape>/.exec(COMMENTED)![0];
    expect(kept).toBe(COMMENTED.replace(own, "").replace('\n      <bpmndi:BPMNEdge id="Edge_Review"', `${own}\n      <bpmndi:BPMNEdge id="Edge_Review"`));
  });

  it("does not follow the order the editor reads shapes in", () => {
    const block = /<bpmndi:BPMNShape id="Shape_Start"[\s\S]*?<\/bpmndi:BPMNShape> /.exec(rewritten(COMMENTED))![0];
    const before = rewritten(COMMENTED).replace(block, "").replace('<bpmndi:BPMNEdge id="Edge_Review"', `${block}<bpmndi:BPMNEdge id="Edge_Review"`);
    const kept = keepBpmnText(COMMENTED, before, before.replace('x="460" y="160"', 'x="500" y="160"'))!;
    expect(kept).toBe(COMMENTED.replace('x="460" y="160"', 'x="500" y="160"'));
  });

  it("leaves alone what the editor changes by habit, before any edit", () => {
    const original = EXAMPLE.replace('x="240" y="140"', 'x="240.0" y="140"');
    const edited = rewritten(EXAMPLE).replace('name="Review order"', 'name="Check &amp; &lt;review&gt;"');
    const kept = keepBpmnText(original, rewritten(EXAMPLE), edited)!;
    expect(kept).toContain('x="240.0" y="140"');
    expect(new DOMParser().parseFromString(kept, "application/xml").querySelector("[id=Task_Review]")!.getAttribute("name")).toBe("Check & <review>");
  });

  it("gives up on a document type declaration and on XML that does not parse", () => {
    const before = rewritten(EXAMPLE);
    expect(keepBpmnText(EXAMPLE.replace("<bpmn:definitions", "<!DOCTYPE x>\n<bpmn:definitions"), before, before)).toBeNull();
    expect(keepBpmnText("<bpmn:definitions", before, before)).toBeNull();
  });
});
