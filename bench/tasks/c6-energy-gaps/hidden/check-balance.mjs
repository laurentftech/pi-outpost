import fs from "node:fs";

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const got = read("bilan-2026.json");
const expected = read("expected.json");
const failures = [];
/** Every figure, to the kilogram or the kilowatt-hour; a null must be a null, neither a number nor left out. */
const compare = (name, value, wanted) => {
  if (wanted !== null && typeof wanted === "object") {
    for (const key of Object.keys(wanted)) compare(`${name}.${key}`, value?.[key], wanted[key]);
  } else if (wanted === null ? value !== null : typeof value !== "number" || Math.abs(value - wanted) > 1) failures.push(`${name}: got ${JSON.stringify(value)}, expected ${wanted}`);
};
compare("sites", got.sites, expected.sites);
compare("ensemble", got.ensemble, expected.ensemble);
const missing = (Array.isArray(got.manquants) ? got.manquants : []).map((entry) => String(entry?.site)).sort();
if (String(missing) !== "Brest,Nantes") failures.push(`manquants: got [${missing}], expected one entry for Brest and one for Nantes`);
if (failures.length > 0) {
  console.log(failures.join("\n"));
  process.exit(1);
}
