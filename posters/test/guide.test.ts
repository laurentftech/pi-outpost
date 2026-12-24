/**
 * One guide for every host (poster-documents: ThePosterGuide). The Claude extension's and
 * the Open WebUI server's descriptions embed POSTER_GUIDE from code, which their own tests
 * check; pi-outpost's skill is Markdown and cannot import it, so this holds it to the same
 * words — and to a skeleton that really is a poster.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readPage } from "../src/format.ts";
import { POSTER_EXAMPLE, POSTER_GUIDE } from "../src/guide.ts";

const SKILL = fs.readFileSync(fileURLToPath(new URL("../../skills/posters/SKILL.md", import.meta.url)), "utf8").replace(/\r\n/g, "\n");

// openlore: scenario=EveryHostGivesTheSameGuide spec=poster-documents
test("EveryHostGivesTheSameGuide (pi-outpost): the posters skill holds the guide and the example word for word", () => {
  assert.ok(SKILL.includes(POSTER_GUIDE), "the skill holds POSTER_GUIDE");
  assert.ok(SKILL.includes(POSTER_EXAMPLE.css), "the skill holds the example's stylesheet");
  assert.ok(SKILL.includes(POSTER_EXAMPLE.html), "the skill holds the example's markup");
});

test("The skill's skeleton, filled with its example, is a poster the editor opens", () => {
  const skeleton = /## The skeleton[\s\S]*?```html\n([\s\S]*?)```/.exec(SKILL)![1]!;
  const page = skeleton.replace("STYLESHEET", POSTER_EXAMPLE.css).replace("MARKUP", POSTER_EXAMPLE.html);
  assert.deepEqual(readPage(page), { html: POSTER_EXAMPLE.html, css: POSTER_EXAMPLE.css, format: "A4-portrait", title: "Our class rules" });
});

// openlore: scenario=TheGuideTeachesSlotsAndDrawings spec=poster-documents
test("TheGuideTeachesSlotsAndDrawings: frames for the person's pictures, drawings in their own element, markers kept", () => {
  assert.match(POSTER_GUIDE, /<img data-poster-picture="bread" alt="bread">/);
  assert.match(POSTER_GUIDE, /the editor removes that look from a frame once it is filled/, "the empty look goes once filled");
  assert.match(POSTER_GUIDE, /<div class="drawing"> holding one <svg> with a viewBox/);
  assert.match(POSTER_GUIDE, /with no text inside/);
  assert.match(POSTER_GUIDE, /poster-picture:2.*Keep every marker exactly as it is/s);
  assert.doesNotMatch(POSTER_GUIDE, /No picture embedded as data|small inline SVG shapes/);
  // The example shows both: a drawing in its holder, and an empty frame styled as empty.
  assert.match(POSTER_EXAMPLE.html, /<div class="drawing"><svg viewBox="[^"]+">/);
  assert.match(POSTER_EXAMPLE.html, /<img class="photo" data-poster-picture="class photo" alt="Our class">/);
  assert.match(POSTER_EXAMPLE.css, /\.photo \{[^}]*border: 4px dashed/);
});

test("The skill tells the agent to read posters with read, keep markers, and leave picture frames for the user", () => {
  assert.match(SKILL, /read the file first\*\* with `read`, never with `bash`/);
  assert.match(SKILL, /keep markers exactly as you read them/);
  assert.match(SKILL, /double-click it in the editor\s+to put their picture in/);
  assert.match(SKILL, /call `poster_pictures` with the file's path to look at them/);
  // openlore: scenario=TheSkillNamesDiagramFrames spec=poster-files
  assert.match(SKILL, /data-drawio="\.\.\/docs\/architecture\.drawio" data-drawio-page="Overview"/, "TheSkillNamesDiagramFrames: the frame's attributes");
  assert.match(SKILL, /the editor draws it there when the user opens the poster/, "TheSkillNamesDiagramFrames: the editor fills it");
  assert.match(SKILL, /Never copy a\s+diagram's SVG into the markup/, "TheSkillNamesDiagramFrames: never inline the SVG");
  // openlore: scenario=TheSkillNamesPictureFrames spec=poster-files
  assert.match(SKILL, /data-picture-file="\.\.\/figures\/architecture\.svg"/, "TheSkillNamesPictureFrames: the frame's attribute");
  assert.match(SKILL, /a figure you wrote with\s+`write_structure_figure`/, "TheSkillNamesPictureFrames: its own figures go this way");
  assert.match(SKILL, /the editor puts it there when the user opens the poster/, "TheSkillNamesPictureFrames: the editor fills it");
  assert.match(SKILL, /Never paste a picture file's SVG into the markup/, "TheSkillNamesPictureFrames: never inline the SVG");
});

// openlore: scenario=TheAgentChecksAPosterItWrote spec=poster-files
test("The skill asks for poster_check after writing a poster, and after every write or edit of it", () => {
  assert.match(SKILL, /Run `poster_check` with the file's path, and fix what it reports/);
  assert.match(SKILL, /Run it again after every\s+write or edit of the poster/);
});

// openlore: scenario=PicturesNotAttachedStillGetAFrame spec=poster-files
test("PicturesNotAttachedStillGetAFrame: the skill saves attached pictures and names their files, and leaves a frame empty only for the others", () => {
  const step = /\n5\. ([\s\S]*?)\n6\. /.exec(SKILL)![1]!.replace(/\s+/g, " ");
  assert.match(step, /attached pictures\*\*.*call `attached_pictures`.*save the ones to use.*lay out a frame naming each file as in step 7/);
  assert.match(step, /Never leave an empty frame for a picture they attached/);
  assert.match(step, /For pictures they have but did not attach, lay out an empty frame for each/);
  assert.doesNotMatch(SKILL, /cannot copy a picture you were\s+shown/);
  const decorate = /\n9\. ([\s\S]*?)\n\n/.exec(SKILL)![1]!.replace(/\s+/g, " ");
  assert.match(decorate, /finished poster.*keep the user's touch-ups and pictures.*cover no text/);
});
