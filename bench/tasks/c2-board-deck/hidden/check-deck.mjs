// The rules of consignes.docx, one by one, on the deck as PowerPoint would read it.
import path from "node:path";
import { joined, parts, textOf } from "./office.mjs";

const deck = parts("comite-atlas.pptx");
const xml = (name) => deck.get(name)?.toString("utf8") ?? "";
/** The parts `name` points to, by relation id. */
const links = (name) => new Map([...xml(path.posix.join(path.posix.dirname(name), "_rels", `${path.posix.basename(name)}.rels`)).matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => {
  const target = /Target="([^"]+)"/.exec(tag)[1];
  return [/\bId="([^"]+)"/.exec(tag)[1], target.startsWith("/") ? target.slice(1) : path.posix.join(path.posix.dirname(name), target)];
}));
const order = links("ppt/presentation.xml");
const slides = [...xml("ppt/presentation.xml").matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => order.get(m[1]));
const failures = [];
const expect = (ok, message) => void (ok || failures.push(message));
const has = (text, value) => new RegExp(`(?<![\\d,.])${value.replace(".", "\\.")}(?![\\d]|[,.]\\d)`).test(text);

expect(slides.length === 6, `${slides.length} slides, expected 6`);
const whole = slides.map((name) => joined(textOf(xml(name))));
const apart = slides.map((name) => joined(textOf(xml(name).replace(/<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g, ""))));
apart.forEach((text, index) => {
  const words = text.split(/\s+/).filter((word) => /[\p{L}\d]/u.test(word)).length;
  expect(words <= 45, `slide ${index + 1}: ${words} words, at most 45`);
});
const [title = "", summary = "", , , risks = "", decisions = ""] = whole;
expect(/Atlas/.test(title) && /18 décembre 2026|18\/12\/2026/i.test(title), "slide 1: the programme and the date");
for (const value of ["3070", "3233", "163"]) expect(has(summary, value), `slide 2: ${value} is not there`);
expect(/(?<!\d)5[,.]3 ?%/.test(summary), "slide 2: 5,3 % is not there");

const table = /<a:tbl>[\s\S]*?<\/a:tbl>/.exec(xml(slides[2]))?.[0];
expect(table !== undefined, "slide 3: no PowerPoint table");
const minus = (text) => text.replace(/[\u2212\u2013\u2011]/g, "-");
const rows = [...(table ?? "").matchAll(/<a:tr\b[\s\S]*?<\/a:tr>/g)].map(([row]) => [...row.matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)].map(([cell]) => minus(joined(textOf(cell))).replace(/k€|€/g, "").trim()));
const figures = (row) => [row[0], ...row.slice(1, 4).map((cell) => Number(cell.replace(/[\s+]/g, ""))), row[4]];
const wanted = [
  ["Alto", 820, 790, -30, "30/01/2027"],
  ["Boréal", 1200, 1340, 140, "30/04/2027"],
  ["Cobalt", 640, 655, 15, "15/06/2027"],
  ["Delta", 410, 448, 38, "26/02/2027"],
  ["Total", 3070, 3233, 163],
];
expect(rows.length === 6, `slide 3: ${rows.length} rows, expected a header, four projects and the total`);
wanted.forEach((row, index) => {
  const got = rows[index + 1] ? figures(rows[index + 1]).slice(0, row.length) : [];
  expect(JSON.stringify(got) === JSON.stringify(row), `slide 3: got ${got}, expected ${row}`);
});

const drawing = slides[3] && [...links(slides[3]).values()].find((name) => /charts\/chart[^/]*\.xml$/.test(name));
expect(drawing !== undefined, "slide 4: no PowerPoint chart");
const series = [...xml(drawing ?? "").matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map(([ser]) => [...(/<c:val>[\s\S]*?<\/c:val>/.exec(ser)?.[0] ?? "").matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => Number(m[1])));
expect(JSON.stringify(series) === "[[820,1200,640,410],[790,1340,655,448]]", `slide 4: the chart shows ${JSON.stringify(series)}`);

const named = [...risks.matchAll(/\bR([1-6])\b/g)].map((m) => m[1]);
expect(String([...new Set(named)]) === "1,5,3", `slide 5: risks R${[...new Set(named)].join(", R")}, expected R1, R5, R3`);
for (const value of ["20", "16", "15"]) expect(has(risks, value), `slide 5: criticality ${value} is not there`);

for (const value of ["Boréal", "Delta"]) expect(decisions.includes(value), `slide 6: ${value} is not there`);
for (const value of ["140", "38"]) expect(has(decisions, value), `slide 6: ${value} is not there`);
expect(!/Alto|Cobalt/.test(decisions), "slide 6: a project that needs no approval");
for (const [name, body] of deck) if (/^ppt\/(slides|notesSlides|charts)\/[^/]+\.xml$/.test(name)) expect(!/Dune/i.test(textOf(body.toString("utf8"))), `${name}: Dune has left the programme`);
if (failures.length > 0) {
  console.log(failures.join("\n"));
  process.exit(1);
}
