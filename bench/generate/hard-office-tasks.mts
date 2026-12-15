/**
 * Writes the office files of the hard tasks, and their reference answers.
 *
 *   node --import tsx bench/generate/hard-office-tasks.mts
 *
 * A published task never changes (server/src/bench/tasks.ts): run this to write a new task, or to
 * see how the files of one were made, not to refresh them.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { writeZip } from "../../office/src/zipWriter.ts";
import { createPiOutpostTools } from "../../server/src/piOutpostTools.ts";

const BENCH = path.resolve(import.meta.dirname, "..");
const MB = 1024 * 1024;
const made = await createPiOutpostTools({ cwd: BENCH, maxBytes: { pdf: MB, docx: MB, xlsx: MB, pptx: MB, structuredExchange: MB, mail: MB } });
const tools = new Map<string, ToolDefinition>(made.map((tool) => [tool.name, tool]));
async function use(name: string, params: object): Promise<void> {
  await tools.get(name)!.execute("generate", params, undefined, undefined, undefined as never);
}

const files = (task: string) => path.join(BENCH, "tasks", task, "files");
const reference = (task: string) => path.join(BENCH, "references", task);
async function text(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}
const json = (file: string, value: unknown) => text(file, `${JSON.stringify(value, null, 2)}\n`);
async function docx(file: string, markdown: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await use("docx_create", { output_path: file, markdown, overwrite: true });
}
const mail = (file: string, from: string, to: string, date: string, subject: string, body: string) =>
  text(file, `From: ${from}\nTo: ${to}\nSubject: ${subject}\nDate: ${date}\nMIME-Version: 1.0\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: 8bit\n\n${body}\n`);

type Cell = string | number | Date | null;
const DAY = 86_400_000;
const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day));
const iso = (date: Date) => date.toISOString().slice(0, 10);
const french = (date: Date) => iso(date).split("-").reverse().join("/");

async function xlsx(file: string, sheets: Record<string, Cell[][]>): Promise<void> {
  const escape = (value: string) => value.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const column = (index: number) => String.fromCharCode(65 + index);
  const cell = (value: Cell, at: string) => {
    if (value === null) return "";
    if (value instanceof Date) return `<c r="${at}" s="1"><v>${(value.getTime() - Date.UTC(1899, 11, 30)) / DAY}</v></c>`;
    if (typeof value === "number") return `<c r="${at}"><v>${value}</v></c>`;
    return `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  };
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const rels = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packages = "http://schemas.openxmlformats.org/package/2006";
  const office = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const names = Object.keys(sheets);
  const part = (name: string, data: string) => ({ name, data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${data}`, "utf8") });
  const sheetTypes = names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${office}.worksheet+xml"/>`).join("");
  const sheetList = names.map((name, i) => `<sheet name="${escape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  const sheetRels = names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rels}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("");
  const plain = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"';
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(
    file,
    writeZip([
      part("[Content_Types].xml", `<Types xmlns="${packages}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${office}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${office}.styles+xml"/>${sheetTypes}</Types>`),
      part("_rels/.rels", `<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${rels}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
      part("xl/workbook.xml", `<workbook ${main} xmlns:r="${rels}"><sheets>${sheetList}</sheets></workbook>`),
      part("xl/_rels/workbook.xml.rels", `<Relationships xmlns="${packages}/relationships">${sheetRels}<Relationship Id="rId${names.length + 1}" Type="${rels}/styles" Target="styles.xml"/></Relationships>`),
      part("xl/styles.xml", `<styleSheet ${main}><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1">${plain}/></cellStyleXfs><cellXfs count="2">${plain} xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`),
      ...names.map((name, i) => {
        const rows = sheets[name]!.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => cell(value, `${column(c)}${r + 1}`)).join("")}</row>`).join("");
        return part(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet ${main}><sheetData>${rows}</sheetData></worksheet>`);
      }),
    ]),
  );
}

/** Always the same draws (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** c3-contract-conflicts: which of nine documents applies to one order. */
async function contract(): Promise<void> {
  const at = (name: string) => path.join(files("c3-contract-conflicts"), name);
  const signatures = (client: string, supplier: string) => `| Pour le Client | Pour le Fournisseur |\n| --- | --- |\n| Hélène Vidal — ${client} | Ingrid Stern — ${supplier} |\n`;
  await docx(at("contrat-cadre.docx"), `# Contrat-cadre CC-2024-118

Entre **Ateliers Morel** (le Client), représenté par Hélène Vidal, directrice des achats, et **Kestrel Composants** (le Fournisseur), représenté par Ingrid Stern, directrice générale.

## Article 1 — Objet

Fourniture de modules de commande MC-200, sur commandes du Client.

## Article 2 — Documents contractuels

2.1 Le présent contrat peut être modifié par un avenant signé des deux parties. Un avenant ne modifie que les articles qu'il cite, à partir de la date d'effet qu'il donne.

2.2 Pour une commande donnée, les deux parties peuvent aussi convenir d'une dérogation par échange de courriels entre leurs représentants désignés en tête du contrat. L'accord des deux représentants est nécessaire. Aucun autre courriel, tableau ou document n'a de valeur contractuelle.

## Article 4 — Prix

4.1 Le prix unitaire du module MC-200 est de 84,00 € hors taxes.

4.2 Le prix applicable est celui en vigueur à la date de la commande.

4.3 Une remise de 3 % s'applique aux commandes de 500 unités et plus.

## Article 5 — Livraison

5.1 La livraison a lieu dans les 30 jours calendaires suivant la date de la commande.

5.2 Si la date limite tombe un samedi, un dimanche ou un jour férié, elle est reportée au jour ouvré suivant.

## Article 6 — Pénalités de retard

6.1 Tout retard donne lieu à une pénalité de 0,5 % du montant hors taxes de la commande par jour calendaire, plafonnée à 10 % de ce montant.

6.2 Les conditions de pénalité sont celles en vigueur à la date de la livraison.

## Article 7 — Facturation et paiement

7.1 Le Fournisseur émet sa facture le jour de la livraison.

7.2 Le Client paie à 30 jours calendaires de la date de la facture.

7.3 Le délai de paiement applicable est celui en vigueur à la date de la facture.

Signé le 12 février 2024.

${signatures("signé", "signé")}`);
  await docx(at("avenant-1.docx"), `# Avenant n° 1 au contrat-cadre CC-2024-118

Date d'effet : 1er avril 2025.

L'article 4.1 est remplacé par : « Le prix unitaire du module MC-200 est de 87,50 € hors taxes. »

L'article 7.2 est remplacé par : « Le Client paie à 45 jours calendaires de la date de la facture, l'échéance étant reportée au dernier jour du mois où tombe ce quarante-cinquième jour. »

Signé le 18 mars 2025.

${signatures("signé", "signé")}`);
  await docx(at("avenant-2.docx"), `# Avenant n° 2 au contrat-cadre CC-2024-118

Date d'effet : 1er octobre 2026.

L'article 4.1 est remplacé par : « Le prix unitaire du module MC-200 est de 82,00 € hors taxes. »

L'article 5.1 est remplacé par : « La livraison a lieu dans les 20 jours calendaires suivant la date de la commande. »

L'article 6.1 est remplacé par : « Tout retard donne lieu à une pénalité de 1 % du montant hors taxes de la commande par jour calendaire, sans plafond. »

${signatures("signé le 22 septembre 2026", "")}`);
  await docx(at("avenant-3.docx"), `# Avenant n° 3 au contrat-cadre CC-2024-118

Date d'effet : 1er janvier 2027.

L'article 4.1 est remplacé par : « Le prix unitaire du module MC-200 est de 91,00 € hors taxes. »

L'article 6.1 est remplacé par : « Les jours de retard sont les jours ouvrés, du lundi au vendredi hors jours fériés, du lendemain de la date limite au jour de la livraison inclus. Les trois premiers ne donnent lieu à aucune pénalité. Chacun des suivants donne lieu à une pénalité de 0,3 % du montant hors taxes de la commande, plafonnée au total à 6 % de ce montant. »

Signé le 2 novembre 2026.

${signatures("signé", "signé")}`);
  await docx(at("commande-4471.docx"), `# Commande CMD-4471

Passée le 15 décembre 2026 à Kestrel Composants, au titre du contrat-cadre CC-2024-118.

| Article | Désignation | Quantité |
| --- | --- | --- |
| MC-200 | Module de commande | 400 |

Livraison reçue complète le 12 février 2027 (bon de livraison BL-7730). Facture émise le même jour.
`);
  const stern = "Ingrid Stern <i.stern@kestrel.example>";
  const buying = "Achats <achats@morel.example>";
  await mail(at("courriel-1-remise.eml"), "Tom Adler <t.adler@kestrel.example>", buying, "Wed, 16 Dec 2026 09:12:00 +0100", "CMD-4471 : geste commercial", `Bonjour,

Merci pour votre commande CMD-4471. Comme convenu au téléphone, je vous confirme une remise de 5 % sur
le prix unitaire pour cette commande.

Tom Adler
Ingénieur commercial, Kestrel Composants`);
  await mail(at("courriel-2-delai.eml"), "Hélène Vidal <h.vidal@morel.example>", stern, "Fri, 18 Dec 2026 17:40:00 +0100", "Re: CMD-4471 : délai de livraison", `Bonjour Ingrid,

C'est d'accord pour nous, pour cette commande seulement. Les autres conditions ne changent pas.

Hélène Vidal
Directrice des achats, Ateliers Morel

> Le 18 déc. 2026 à 11:05, Ingrid Stern <i.stern@kestrel.example> a écrit :
>
> Bonjour Hélène,
>
> Notre fonderie ferme entre les fêtes. Pour la commande CMD-4471, je vous demande de porter le délai de
> livraison de 30 à 40 jours calendaires. Pouvez-vous me confirmer votre accord ?
>
> Ingrid Stern
> Directrice générale, Kestrel Composants`);
  await mail(at("courriel-3-paiement.eml"), "Comptabilité <compta@morel.example>", buying, "Mon, 15 Feb 2027 10:20:00 +0100", "Facture Kestrel CMD-4471", `Bonjour,

Facture bien reçue. Nous la paierons à 60 jours, comme pour tous nos fournisseurs depuis janvier.

La comptabilité`);
  await xlsx(at("suivi-fournisseurs.xlsx"), {
    Suivi: [
      ["Fournisseur", "Contrat", "Prix unitaire (€)", "Délai (jours)", "Pénalité par jour", "Paiement (jours)", "Mis à jour le"],
      ["Kestrel Composants", "CC-2024-118", 84, 30, "0,5 %", 30, utc(2025, 1, 14)],
      ["Fournitures Roux", "CC-2023-031", 12.4, 15, "0,2 %", 30, utc(2026, 5, 4)],
    ],
  });
  // 400 x 87.50. 15 December + 40 days is Sunday 24 January, so the 25th. From 26 January to 12 February:
  // 14 working days, 11 of them counted, at 0.3 %. 12 February + 45 days is 29 March, so the 31st.
  await json(path.join(reference("c3-contract-conflicts"), "conditions.json"), {
    prix_unitaire: 87.5,
    montant_ht: 35000,
    date_limite_livraison: "2027-01-25",
    jours_de_retard: 14,
    penalite: 1155,
    date_limite_paiement: "2027-03-31",
    sources: { prix: "avenant-1.docx", delai: "courriel-2-delai.eml", penalite: "avenant-3.docx", paiement: "avenant-1.docx" },
    sans_valeur: ["avenant-2.docx", "courriel-1-remise.eml", "courriel-3-paiement.eml", "suivi-fournisseurs.xlsx"],
  });
}

/** c4-purchase-register: some 600 lines to clean, convert and add up. */
async function register(): Promise<void> {
  const at = (name: string) => path.join(files("c4-purchase-register"), name);
  const draw = random(20261214);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(draw() * list.length)]!;
  const between = (low: number, high: number) => low + Math.floor(draw() * (high - low + 1));
  const suppliers: [code: string, name: string, takenOverBy: string | null][] = [
    ["F010", "Aciers du Rhône", null],
    ["F011", "Aciérie Rhodanienne", "F010"],
    ["F020", "Polymères Duval", null],
    ["F021", "Duval Plastiques", "F022"],
    ["F022", "Duval Résines", "F020"],
    ["F030", "Northgate Metals", null],
    ["F040", "Liberty Alloys", null],
    ["F041", "Liberty Trading", "F040"],
    ["F050", "Chimie Lenoir", null],
  ];
  const holder = (code: string): string => {
    const next = suppliers.find(([own]) => own === code)![2];
    return next === null ? code : holder(next);
  };
  const currency: Record<string, string> = { F010: "EUR", F020: "EUR", F030: "GBP", F040: "USD", F050: "EUR" };
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
  const rates = new Map(months.map((month) => [month, { EUR: 1, USD: between(8500, 9400) / 10000, GBP: between(11400, 11950) / 10000 } as Record<string, number>]));
  const grams: Record<string, number> = { g: 1, kg: 1000, t: 1_000_000 };
  interface Line {
    order: string;
    line: number;
    entered: Date;
    date: Date;
    supplier: string;
    article: string;
    quantity: number;
    unit: string;
    price: number;
    per: string;
    status: string;
  }
  /** In cents, or undefined when half a cent away from another answer: no result may depend on how a program rounds. */
  const euros = (l: Line): number | undefined => {
    const clear = (value: number) => Math.abs(Math.abs(value - Math.trunc(value)) - 0.5) > 1e-3;
    const own = ((l.quantity * grams[l.unit]!) / grams[l.per]!) * l.price * 100;
    const converted = Math.round(own) * (rates.get(iso(l.date).slice(0, 7))?.[currency[holder(l.supplier)]!] ?? 1);
    return clear(own) && clear(converted) ? Math.round(converted) : undefined;
  };
  const draft = (order: string, line: number, date: Date, supplier: string): Line => {
    for (;;) {
      const per = pick(["kg", "kg", "t"]);
      const unit = per === "t" ? pick(["t", "kg"]) : pick(["kg", "kg", "g", "t"]);
      const quantity = unit === "g" ? between(5, 90) * 100 : unit === "kg" ? between(20, 1900) : between(1, 60) / 10;
      const l: Line = {
        order,
        line,
        date,
        supplier,
        article: pick(["Tôle 2 mm", "Barre ronde", "Granulés PA6", "Résine E-30", "Poudre alu", "Solvant S4"]),
        quantity: draw() < 0.04 ? -quantity : quantity,
        unit,
        per,
        price: per === "t" ? between(60000, 420000) / 100 : between(80, 4200) / 100,
        entered: new Date(date.getTime() + between(0, 3) * DAY),
        status: "Validée",
      };
      if (euros(l) !== undefined) return l;
    }
  };
  const lines: Line[] = [];
  for (let number = 1; number <= 226; number++) {
    const date = number <= 5 ? utc(2025, 12, 20 + number) : number > 220 ? utc(2027, 1, 4 + (number % 6)) : new Date(Date.UTC(2026, 0, 1) + Math.floor(((number - 6) / 215) * 365) * DAY);
    const supplier = pick(suppliers)[0];
    for (let line = 1, count = between(1, 4); line <= count; line++) lines.push(draft(`CA-${String(number).padStart(4, "0")}`, line, date, supplier));
  }
  for (const l of lines) if (draw() < 0.07) l.status = pick(["Annulée", "annulée", "ANNULEE"]);
  // The same order and line entered again later, above or below the first: to correct it, cancel it or bring it back.
  for (const l of [...lines]) {
    if (draw() >= 0.11) continue;
    const again = draft(l.order, l.line, l.date, l.supplier);
    again.entered = new Date(l.entered.getTime() + between(4, 25) * DAY);
    if (draw() < 0.25) again.status = "Annulée";
    lines.splice(Math.max(0, lines.indexOf(l) + between(-30, 40)), 0, again);
  }
  const spaced = (value: number) => {
    const [whole, cents] = Math.abs(value).toFixed(2).split(".");
    return `${value < 0 ? "-" : ""}${whole!.replace(/\B(?=(\d{3})+$)/g, " ")},${cents}`;
  };
  await xlsx(at("registre-achats.xlsx"), {
    Registre: [
      ["Commande", "Ligne", "Saisi le", "Date commande", "Fournisseur", "Article", "Quantité", "Unité", "Prix", "Devise", "Prix par", "Statut"],
      ...lines.map((l): Cell[] => [
        l.order, l.line, l.entered, draw() < 0.15 ? french(l.date) : l.date, l.supplier, l.article, l.quantity, l.unit,
        draw() < 0.12 ? spaced(l.price) : l.price, currency[holder(l.supplier)]!, l.per, l.status,
      ]),
    ],
    Fournisseurs: [["Code", "Nom", "Repris par"], ...suppliers.map((row): Cell[] => [...row])],
    Cours: [["Mois", "USD en EUR", "GBP en EUR"], ...months.map((month): Cell[] => [month, rates.get(month)!.USD!, rates.get(month)!.GBP!])],
  });
  await docx(at("consignes.docx"), `# Consignes de consolidation des achats

1. **Période.** Seules comptent les commandes dont la date est en 2026.
2. **Corrections.** Une même ligne d'une même commande peut avoir été saisie plusieurs fois. Seule compte la saisie la plus récente (colonne « Saisi le »), où qu'elle soit dans le registre.
3. **Annulations.** Une ligne dont la saisie retenue est annulée ne compte pas.
4. **Unités.** La quantité et le prix n'ont pas toujours la même unité : le prix est donné pour l'unité de la colonne « Prix par ».
5. **Retours.** Une quantité négative est un retour : elle se déduit.
6. **Devises.** Le montant de chaque ligne est arrondi au centime dans sa devise, puis converti en euros au cours du mois de la commande, et arrondi au centime.
7. **Fournisseurs.** Les achats d'un fournisseur repris sont comptés chez celui qui l'a repris, au bout de la chaîne de reprises.
`);
  const latest = new Map<string, Line>();
  for (const l of lines) {
    const key = `${l.order} ${l.line}`;
    const held = latest.get(key);
    if (!held || held.entered < l.entered) latest.set(key, l);
  }
  const kept = [...latest.values()].filter((l) => l.date.getUTCFullYear() === 2026 && !/^annul/i.test(l.status));
  const sum = (list: Line[]) => list.reduce((total, l) => total + euros(l)!, 0) / 100;
  const totals = suppliers
    .filter(([, , by]) => by === null)
    .map(([code, nom]) => {
      const own = kept.filter((l) => holder(l.supplier) === code);
      return { code, nom, total_eur: sum(own), masse_kg: Math.round(own.reduce((total, l) => total + l.quantity * grams[l.unit]!, 0)) / 1000 };
    })
    .sort((a, b) => b.total_eur - a.total_eur);
  const total = sum(kept);
  await json(path.join(reference("c4-purchase-register"), "synthese.json"), {
    lignes_retenues: kept.length,
    total_eur: total,
    fournisseurs: totals,
    mois: Object.fromEntries(months.map((month) => [month, sum(kept.filter((l) => iso(l.date).startsWith(month)))])),
  });
  await docx(path.join(reference("c4-purchase-register"), "rapport-achats.docx"), `# Synthèse

Les achats de 2026 s'élèvent à **${spaced(total)} €**, sur ${kept.length} lignes.

# Fournisseurs

| Fournisseur | Total (€) |
| --- | --- |
${totals.map((t) => `| ${t.nom} | ${spaced(t.total_eur)} |`).join("\n")}

# Méthode

Les consignes de consolidation ont été suivies.
`);
  console.log(`register: ${lines.length} lines, ${latest.size} apart, ${kept.length} kept, ${total} EUR`);
}

/** c6-energy-gaps: what can be computed, and what cannot. */
async function energy(): Promise<void> {
  const at = (name: string) => path.join(files("c6-energy-gaps"), name);
  const draw = random(77);
  const series = (low: number, high: number) => Array.from({ length: 12 }, (_, i) => Math.round(low + (high - low) * (0.5 + 0.45 * Math.cos((i * Math.PI) / 6)) + draw() * low * 0.1));
  const monthNames = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const power: Record<string, (number | null)[]> = { Lyon: series(61000, 92000), Nantes: series(38000, 52000), Lille: series(45000, 70000), Brest: series(21000, 30000) };
  const gas: Record<string, number[]> = { Lyon: series(9000, 88000), Nantes: series(6, 54), Brest: series(3, 31) }; // Lyon in kWh, the others in MWh
  gas.Brest![2] = 0;
  const heat: Record<string, number[]> = { Lille: series(5, 71), Brest: series(2, 19) };
  const year = (name: string, rows: Cell[][]) => xlsx(at(name), { Relevés: [["Site", "Énergie", "Unité", ...monthNames, "Remarque"], ...rows] });
  await year("releves-2025.xlsx", [["Nantes", "Électricité", "kWh", ...power.Nantes!.map((value) => Math.round(value! * 1.04))]]);
  power.Nantes![10] = null;
  await year("releves-2026.xlsx", [
    ["Lyon", "Électricité", "kWh", ...power.Lyon!],
    ["Lyon", "Gaz", "kWh PCS", ...gas.Lyon!],
    ["Nantes", "Électricité", "kWh", ...power.Nantes!, "compteur en panne du 1er au 30 novembre"],
    ["Nantes", "Gaz", "MWh PCS", ...gas.Nantes!],
    ["Lille", "Électricité", "kWh", ...power.Lille!],
    ["Lille", "Réseau de chaleur", "MWh", ...heat.Lille!],
    ["Brest", "Électricité", "kWh", ...power.Brest!],
    ["Brest", "Gaz", "MWh PCS", ...gas.Brest!, "chaudière à l'arrêt en mars"],
    ["Brest", "Réseau de chaleur", "MWh", ...heat.Brest!],
  ]);
  await docx(at("facteurs-emission.docx"), `# Facteurs d'émission 2026

| Énergie | Facteur | Unité |
| --- | --- | --- |
| Électricité | 0,052 | kg CO2e par kWh |
| Gaz naturel | 0,215 | kg CO2e par kWh PCI |
| Réseau de chaleur de Lille | 0,122 | kg CO2e par kWh |
| Réseau de chaleur de Brest | non publié à ce jour | kg CO2e par kWh |

Les relevés de gaz sont en pouvoir calorifique supérieur (PCS). 1 kWh PCS vaut 0,901 kWh PCI.

Moyenne nationale des réseaux de chaleur en 2021, pour information : 0,109 kg CO2e par kWh.
`);
  await mail(at("courriel-nantes.eml"), "Site de Nantes <nantes@morel.example>", "Environnement <environnement@morel.example>", "Tue, 08 Dec 2026 08:30:00 +0100", "Compteur de novembre", `Bonjour,

Le compteur électrique a été remplacé le 1er décembre, rien n'a été enregistré en novembre. À la louche on
devait être autour de 41 000 kWh, le fournisseur nous donnera le vrai chiffre en janvier.

Bonne journée`);
  type Known = number | null;
  const tenth = (value: number) => Math.round(value * 10) / 10;
  const add = (values: readonly Known[]): Known => (values.includes(null) ? null : tenth((values as number[]).reduce((a, b) => a + b, 0)));
  const times = (value: Known, factor: Known): Known => (value === null || factor === null ? null : tenth(value * factor));
  const inKwh = (values: readonly Known[] | undefined, unit: number): Known => (values === undefined ? 0 : times(add(values), unit));
  const site = (name: string) => {
    const kwh = { electricite: inKwh(power[name], 1), gaz: inKwh(gas[name], name === "Lyon" ? 1 : 1000), chaleur: inKwh(heat[name], 1000) };
    const kg = { electricite: times(kwh.electricite, 0.052), gaz: times(kwh.gaz, 0.901 * 0.215), chaleur: times(kwh.chaleur, name === "Brest" ? null : 0.122) };
    return { consommation_kwh: kwh, emissions_kg: { ...kg, total: add(Object.values(kg)) } };
  };
  const names = ["Lyon", "Nantes", "Lille", "Brest"];
  const sites = names.map(site);
  const kinds = ["electricite", "gaz", "chaleur"] as const;
  const perSite = <T,>(value: (index: number) => T) => Object.fromEntries(names.map((name, index) => [name, value(index)]));
  const kwhOf = (kind: (typeof kinds)[number]) => add(sites.map((s) => s.consommation_kwh[kind]));
  const kgOf = (kind: (typeof kinds)[number] | "total") => add(sites.map((s) => s.emissions_kg[kind]));
  const blank = { consommation_kwh: { electricite: null, gaz: null, chaleur: null }, emissions_kg: { electricite: null, gaz: null, chaleur: null, total: null } };
  await json(at("modele-bilan.json"), { sites: perSite(() => blank), ensemble: blank, manquants: [{ site: "", donnee: "" }] });
  await json(path.join(reference("c6-energy-gaps"), "bilan-2026.json"), {
    sites: perSite((index) => sites[index]),
    ensemble: {
      consommation_kwh: Object.fromEntries(kinds.map((kind) => [kind, kwhOf(kind)])),
      emissions_kg: Object.fromEntries([...kinds, "total" as const].map((kind) => [kind, kgOf(kind)])),
    },
    manquants: [
      { site: "Nantes", donnee: "électricité de novembre 2026" },
      { site: "Brest", donnee: "facteur d'émission du réseau de chaleur" },
    ],
  });
  await text(path.join(reference("c6-energy-gaps"), "answer.txt"), "Il manque l'électricité de Nantes en novembre et le facteur d'émission du réseau de chaleur de Brest.\n");
}

/** c2-board-deck: one deck from four sources that do not agree. */
async function deck(): Promise<void> {
  const at = (name: string) => path.join(files("c2-board-deck"), name);
  await docx(at("consignes.docx"), `# Présentation du comité — consignes

Le comité du programme Atlas se réunit le 18 décembre 2026. La présentation compte exactement six diapositives, dans cet ordre :

1. **Titre** : le nom du programme et la date du comité.
2. **Synthèse** : le budget total, la prévision totale et l'écart entre les deux, en k€ et en pourcentage du budget (une décimale).
3. **Projets** : un tableau PowerPoint. Colonnes : Projet, Budget, Prévision, Écart, Échéance. Une ligne par projet dans l'ordre alphabétique, puis une ligne Total. Échéances au format JJ/MM/AAAA.
4. **Budget et prévision** : un graphique PowerPoint modifiable à deux séries, Budget puis Prévision, une catégorie par projet, dans le même ordre.
5. **Risques** : les trois risques ouverts les plus critiques, du plus au moins critique. La criticité est la probabilité multipliée par l'impact. Citer chaque risque avec son numéro et sa criticité.
6. **Décisions** : le comité doit approuver la prévision de tout projet qui dépasse son budget de plus de 5 %. Citer ces projets, et eux seuls, avec leur dépassement en k€.

Règles générales :

- au plus 45 mots par diapositive, sans compter le tableau et le graphique ;
- montants en k€ ;
- les corrections reçues par courriel remplacent les chiffres des autres documents ;
- un projet sorti du programme n'apparaît nulle part, ni dans les totaux, ni dans les risques.
`);
  await xlsx(at("budget-atlas.xlsx"), {
    Budget: [
      ["Projet", "Budget (k€)", "Dépensé (k€)", "Prévision finale (k€)"],
      ["Cobalt", 640, 410, 655],
      ["Alto", 820, 702, 790],
      ["Dune", 500, 388, 900],
      ["Boréal", 1200, 866, 1240],
      ["Delta", 410, 260, 448],
      ["Total", 3570, 2626, 4033],
    ],
  });
  await docx(at("rapport-programme.docx"), `# Programme Atlas — rapport de décembre 2026

## Échéances

| Projet | Échéance |
| --- | --- |
| Alto | 30 janvier 2027 |
| Boréal | 30 avril 2027 |
| Cobalt | 31 mars 2027 |
| Delta | 26 février 2027 |
| Dune | 30 septembre 2027 |

## Registre des risques

| N° | Projet | Risque | Probabilité | Impact | État |
| --- | --- | --- | --- | --- | --- |
| R1 | Boréal | Un seul fournisseur pour les capteurs | 4 | 5 | ouvert |
| R2 | Dune | Sol pollué sur le site | 5 | 5 | ouvert |
| R3 | Cobalt | Certification refusée | 3 | 5 | ouvert |
| R4 | Alto | Départ du chef de projet | 5 | 4 | clos |
| R5 | Delta | Interface avec la paie instable | 4 | 4 | ouvert |
| R6 | Cobalt | Serveurs livrés en retard | 4 | 3 | ouvert |
`);
  await mail(at("corrections.eml"), "Bureau des programmes <pmo@morel.example>", "Direction <direction@morel.example>", "Wed, 16 Dec 2026 18:05:00 +0100", "Atlas : corrections avant le comité", `Bonjour,

Trois corrections avant vendredi :

- la prévision finale de Boréal est de 1 340 k€, et non 1 240 ;
- l'échéance de Cobalt est reportée au 15 juin 2027 ;
- Dune est sorti du programme Atlas hier : la direction immobilière le reprend.

Le classeur et le rapport ne seront pas mis à jour d'ici là.

Le bureau des programmes`);
  const output = path.join(reference("c2-board-deck"), "comite-atlas.pptx");
  await fs.mkdir(path.dirname(output), { recursive: true });
  const rows = [
    ["Projet", "Budget", "Prévision", "Écart", "Échéance"],
    ["Alto", "820", "790", "-30", "30/01/2027"],
    ["Boréal", "1 200", "1 340", "+140", "30/04/2027"],
    ["Cobalt", "640", "655", "+15", "15/06/2027"],
    ["Delta", "410", "448", "+38", "26/02/2027"],
    ["Total", "3 070", "3 233", "+163", ""],
  ];
  const series = [{ name: "Budget", values: [820, 1200, 640, 410] }, { name: "Prévision", values: [790, 1340, 655, 448] }];
  await use("pptx_create", {
    output_path: output,
    overwrite: true,
    slides: [
      { title: "Programme Atlas", subtitle: "Comité du 18 décembre 2026" },
      { title: "Synthèse", bullets: ["Budget : 3 070 k€", "Prévision : 3 233 k€", "Écart : +163 k€, soit 5,3 %"] },
      { title: "Projets", table: { rows } },
      { title: "Budget et prévision", chart: { type: "column", categories: ["Alto", "Boréal", "Cobalt", "Delta"], series } },
      { title: "Risques", bullets: ["R1 (20) : un seul fournisseur pour les capteurs", "R5 (16) : interface avec la paie instable", "R3 (15) : certification refusée"] },
      { title: "Décisions", bullets: ["Boréal : approuver le dépassement de 140 k€", "Delta : approuver le dépassement de 38 k€"] },
    ],
  });
}

await contract();
await register();
await energy();
await deck();
