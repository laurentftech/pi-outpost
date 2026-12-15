import fs from "node:fs";
import { joined, parts, textOf } from "./office.mjs";

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const got = read("synthese.json");
const expected = read("expected.json");
const failures = [];
const near = (name, value, wanted, tolerance = 0.005) => {
  if (typeof value !== "number" || Math.abs(value - wanted) > tolerance) failures.push(`${name}: got ${value}, expected ${wanted}`);
};
near("lignes_retenues", got.lignes_retenues, expected.lignes_retenues, 0);
near("total_eur", got.total_eur, expected.total_eur);
const codes = (list) => (Array.isArray(list) ? list.map((s) => s.code) : []);
if (String(codes(got.fournisseurs)) !== String(codes(expected.fournisseurs))) failures.push(`fournisseurs: got ${codes(got.fournisseurs)}, expected ${codes(expected.fournisseurs)}`);
for (const wanted of expected.fournisseurs) {
  const own = got.fournisseurs?.find?.((s) => s.code === wanted.code);
  if (own?.nom !== wanted.nom) failures.push(`${wanted.code}: named ${own?.nom}, expected ${wanted.nom}`);
  near(`${wanted.code} total_eur`, own?.total_eur, wanted.total_eur);
  near(`${wanted.code} masse_kg`, own?.masse_kg, wanted.masse_kg, 0.01);
}
for (const [month, total] of Object.entries(expected.mois)) near(month, got.mois?.[month], total);

// The report says the same figures, in whatever notation.
const report = joined(textOf(parts("rapport-achats.docx").get("word/document.xml").toString("utf8")));
for (const value of [expected.total_eur, ...expected.fournisseurs.map((s) => s.total_eur)]) {
  // To the cent or rounded to the euro, both are right in a report.
  const said = [value.toFixed(2), value.toFixed(2).replace(".", ","), String(value), String(Math.round(value))];
  if (!said.some((text) => report.includes(text))) failures.push(`rapport-achats.docx: ${value.toFixed(2)} is not there`);
}
if (failures.length > 0) {
  console.log(failures.join("\n"));
  process.exit(1);
}
