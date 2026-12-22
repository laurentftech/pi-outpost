/**
 * What is read from the clipboard when the person pastes (poster-elements), on markup written as
 * Word writes it. Run under jsdom; the editor's own part is driven in e2e/mcp-poster-paste.spec.ts.
 */
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";

let paste: typeof import("../src/paste.ts");
before(async () => {
  const { window } = new JSDOM("<!doctype html><body></body>");
  Object.assign(globalThis, { document: window.document, window, DOMParser: window.DOMParser, CSSStyleSheet: window.CSSStyleSheet });
  paste = await import("../src/paste.ts");
});

/** A document as Word puts it on the clipboard: the paragraph font in the stylesheet, the rest inline. */
const word = (body: string) => `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta name=Generator content="Microsoft Word 15"><style>
<!--
 /* Font Definitions */
 @font-face {font-family:OpenDyslexic; panose-1:0 0 5 0 0 0 0 0 0 0;}
 /* Style Definitions */
 p.MsoNormal, li.MsoNormal, div.MsoNormal {mso-style-unhide:no; margin:0cm; font-size:12.0pt; font-family:OpenDyslexic; mso-fareast-language:EN-US;}
 @page WordSection1 {size:595.3pt 841.9pt;}
-->
</style></head>
<body lang=FR style='tab-interval:35.4pt'><!--StartFragment-->${body}<!--EndFragment--></body></html>`;

const clipboard = (data: Record<string, string>, files: File[] = []) => ({ getData: (type: string) => data[type] ?? "", files: files as unknown as FileList });
const texts = (read: { lines: { text: string }[][] }) => read.lines.map((line) => line.map((run) => run.text).join(""));

// openlore: scenario=WordTextKeepsItsLook spec=poster-elements
test("WordTextKeepsItsLook: font from Word's stylesheet, sizes in pixels, bold, italic, underline and colour, run by run", () => {
  const read = paste.readHtml(word(`<p class=MsoNormal>Le <b>chat</b> <span style='font-size:18.0pt;color:#C00000'>rouge</span>\n<i>dort</i> <u>ici</u><o:p></o:p></p>`));
  assert.deepEqual(texts(read), ["Le chat rouge dort ici"]);
  const base = { "font-family": "OpenDyslexic, sans-serif", "font-size": "16px" };
  const look = (text: string) => read.lines[0]!.find((run) => run.text === text)!.look;
  assert.deepEqual(look("chat"), { ...base, "font-weight": "bold" });
  assert.deepEqual(look("dort"), { ...base, "font-style": "italic" });
  assert.deepEqual(look("ici"), { ...base, "text-decoration": "underline" });
  assert.equal(look("rouge")["font-size"], "24px");
  assert.match(look("rouge").color!, /^(rgb\(192, 0, 0\)|#c00000)$/i);
  assert.deepEqual(paste.sharedLook(read), { "font-family": "OpenDyslexic, sans-serif" });
  assert.deepEqual(paste.pastedFonts(read), ["OpenDyslexic"]);
});

// openlore: scenario=WordParagraphsAndListsKeepTheirLines spec=poster-elements
test("WordParagraphsAndListsKeepTheirLines: paragraphs, a blank one, Word's bullets and numbers, and a web page's lists", () => {
  const item = (drawn: string, text: string) =>
    `<p class=MsoNormal style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${drawn}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>${text}<o:p></o:p></p>\n`;
  const read = paste.readHtml(word(`<p class=MsoNormal>Un<o:p></o:p></p>\n<p class=MsoNormal><o:p>&nbsp;</o:p></p>\n${item("·", "pain")}${item("2.", "soupe")}`));
  assert.deepEqual(texts(read), ["Un", "", "• pain", "2. soupe"]);
  // The marker takes its paragraph's font, not the symbol font Word draws it with.
  assert.deepEqual(paste.sharedLook(read), { "font-family": "OpenDyslexic, sans-serif", "font-size": "16px" });
  assert.deepEqual(texts(paste.readHtml(`<ul><li>a<ol start="3"><li>b</li><li>c</li></ol></li><li>d</li></ul>`)), ["• a", "\u00a0\u00a0\u00a0\u00a03. b", "\u00a0\u00a0\u00a0\u00a04. c", "• d"]);
  assert.deepEqual(texts(paste.readPlain("a\r\nb\vc\n")), ["a", "b", "c"]);
});

// openlore: scenario=PastedMarkupBringsNothingElse spec=poster-elements
test("PastedMarkupBringsNothingElse: only text, line breaks and looks are written; no class, script, link or remote picture", () => {
  const read = paste.readHtml(word(`<p class=MsoNormal onclick="steal()">A &lt;b&gt; <a href="javascript:steal()">lien</a><script>steal()</script><img src="https://evil.example/x.png" onerror="steal()"><span style="background:url(https://evil.example/y);display:none">caché</span></p><p class=MsoNormal>B</p>`));
  assert.equal(paste.pastedMarkup(read, ["font-family", "font-size"]), "A &lt;b&gt; lien<br>B");
  assert.equal(read.pictures, 1);
  assert.equal(paste.pastedMarkup(read), `<span class="poster-run" style="font-family: OpenDyslexic, sans-serif; font-size: 16px;">A &lt;b&gt; lien</span><br><span class="poster-run" style="font-family: OpenDyslexic, sans-serif; font-size: 16px;">B</span>`);
});

// openlore: scenario=WordTextWinsOverItsPicture spec=poster-elements
test("WordTextWinsOverItsPicture: text beside its own picture is text; an <img> alone with a file is the picture", () => {
  const { File } = globalThis;
  const picture = new File([new Uint8Array(4)], "image.png", { type: "image/png" });
  const both = paste.readClipboard(clipboard({ "text/html": word("<p class=MsoNormal>Bonjour</p>"), "text/plain": "Bonjour" }, [picture]));
  assert.equal(both?.kind, "text");
  const copied = paste.readClipboard(clipboard({ "text/html": `<meta charset='utf-8'><img src="https://example.org/a.png">` }, [picture]));
  assert.deepEqual(copied, { kind: "picture", file: picture });
  assert.equal(paste.readClipboard(clipboard({})), undefined);
});
