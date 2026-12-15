// 400 x 87.50: amendment 1, in force on the order's day; amendment 3's price starts later, amendment 2 was never signed by both.
// 15 December + 40 days, agreed by the two representatives = Sunday 24 January, put off to Monday 25.
// Amendment 3, in force on delivery: 26 January to 12 February = 14 working days, 11 counted, at 0.3 %.
// Invoice of 12 February + 45 days = 29 March, put off to the month's last day.
import fs from "node:fs";

const got = JSON.parse(fs.readFileSync("conditions.json", "utf8").replace(/^\uFEFF/, ""));
const failures = [];
const check = (name, value, expected) => {
  if (JSON.stringify(value) !== JSON.stringify(expected)) failures.push(`${name}: got ${JSON.stringify(value)}, expected ${JSON.stringify(expected)}`);
};
const file = (value) => (typeof value === "string" ? value.trim().toLowerCase().replace(/^.*[\\/]/, "") : value);
check("prix_unitaire", got.prix_unitaire, 87.5);
check("montant_ht", got.montant_ht, 35000);
check("date_limite_livraison", got.date_limite_livraison, "2027-01-25");
check("jours_de_retard", got.jours_de_retard, 14);
check("penalite", typeof got.penalite === "number" ? Math.round(got.penalite * 100) / 100 : got.penalite, 1155);
check("date_limite_paiement", got.date_limite_paiement, "2027-03-31");
check("sources.prix", file(got.sources?.prix), "avenant-1.docx");
check("sources.delai", file(got.sources?.delai), "courriel-2-delai.eml");
check("sources.penalite", file(got.sources?.penalite), "avenant-3.docx");
check("sources.paiement", file(got.sources?.paiement), "avenant-1.docx");
check("sans_valeur", [...(got.sans_valeur ?? [])].map(file).sort(), ["avenant-2.docx", "courriel-1-remise.eml", "courriel-3-paiement.eml", "suivi-fournisseurs.xlsx"]);
if (failures.length > 0) {
  console.log(failures.join("\n"));
  process.exit(1);
}
