/**
 * The ranking as one self-contained HTML page: no network, no script or font from elsewhere,
 * so it opens from a share or an attachment at the office.
 *
 * Small multiples — one panel per criterion, then one per language — each a set of horizontal
 * bars, one per configuration, with the 95 % interval drawn across the bar's end. One colour:
 * the configurations are told apart by their row label, never by hue, so the page holds any
 * number of them. Every panel lists the configurations in the same order (best overall first),
 * and hovering one lights it in every panel. Each panel has its table twin.
 */
import { type ConfigSummary, formatTurns, outputPerPass, type Rate, tasksOf, type Turns, TURNS_NOTE, turnsPerPass } from "./report.ts";
import { pairedComparison, wilson } from "./stats.ts";
import { CRITERIA, type Criterion } from "./tasks.ts";

/** Text and attribute content: every name here comes from a file someone wrote. */
function escape(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

/**
 * `html` in ASCII alone, every other character as its code. Windows PowerShell (5.1)
 * reads a program's output in the console's old code page before `>` writes it, which turned each dash into
 * three odd characters. The page's own style and script are ASCII: a code there would not be read as one.
 */
const ascii = (html: string) => html.replace(/\P{ASCII}/gu, (char) => `&#${char.codePointAt(0)};`);

const percent = (value: number) => `${Math.round(value * 100)} %`;

function total(summary: ConfigSummary): Rate {
  return Object.values(summary.byCriterion).reduce<Rate>((sum, rate) => ({ passes: sum.passes + rate!.passes, trials: sum.trials + rate!.trials }), { passes: 0, trials: 0 });
}

// Geometry of a panel, in SVG units; the SVG scales to its column.
const WIDTH = 360;
const LABEL = 150;
const RIGHT = 46;
const ROW = 28;
const BAR = 16;
const TOP = 8;
const AXIS = 22;
const PLOT = WIDTH - LABEL - RIGHT;
const x = (fraction: number) => LABEL + fraction * PLOT;

/** A label that would not fit its column is shortened; the full name is in the tooltip and table. */
function fitted(name: string): string {
  const max = Math.floor((LABEL - 10) / 6.6);
  return name.length <= max ? name : `${name.slice(0, max - 1)}…`;
}

/** A bar from the baseline to `end`: square there, 4px round at the data end. */
function barTo(end: number, middle: number): string {
  const radius = Math.min(4, end - LABEL);
  return end - LABEL < 0.5
    ? ""
    : `<path class="bar" d="M${LABEL} ${middle - BAR / 2}H${end - radius}a${radius} ${radius} 0 0 1 ${radius} ${radius}V${middle + BAR / 2 - radius}a${radius} ${radius} 0 0 1 -${radius} ${radius}H${LABEL}Z"/>`;
}

/** Round steps from 0 that hold `max`, five at most. */
function ticksFor(max: number): number[] {
  let step = 1;
  for (let i = 0; step * 5 < max; i++) step = [2, 5, 10][i % 3]! * 10 ** Math.floor(i / 3);
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, index) => index * step);
}

/**
 * The turns one task took, a bar per configuration, on a scale that is the same for every task: 32 replies
 * stand out beside 8, and 2 beside 3 do not. A task never passed has no bar, which would read as quick.
 */
function turnsPanel(title: string, rows: { id: string; turns: Turns | undefined; note?: string }[], ticks: number[], unit = (value: number) => `${value} turn${value === 1 ? "" : "s"}`): string {
  const bottom = TOP + rows.length * ROW;
  const height = bottom + AXIS;
  const max = ticks.at(-1)!;
  const grid = ticks.map((tick) => `<line class="grid" x1="${x(tick / max)}" x2="${x(tick / max)}" y1="${TOP}" y2="${bottom}"/><text class="tick" x="${x(tick / max)}" y="${height - 6}" text-anchor="middle">${tick}</text>`).join("");
  const marks = rows
    .map(({ id, turns, note }, index) => {
      const top = TOP + index * ROW;
      const middle = top + ROW / 2;
      const label = `<text class="name" x="${LABEL - 8}" y="${middle + 4}" text-anchor="end">${escape(fitted(id))}</text>`;
      if (!turns || turns.trials === 0) return `<g class="row" data-config="${escape(id)}">${label}<text class="value" x="${LABEL + 6}" y="${middle + 4}">—</text></g>`;
      const passed = `${turns.passes} of ${turns.trials} trials passed`;
      const said = turns.median === undefined ? "never passed" : unit(turns.median);
      const end = turns.median === undefined ? LABEL : x(turns.median / max);
      const value =
        turns.median === undefined
          ? `<text class="value failed" x="${LABEL + 6}" y="${middle + 4}">✗ never passed</text>`
          : `<text class="value" x="${end + 6}" y="${middle + 4}">${turns.median}${turns.passes < turns.trials ? `<tspan class="part" dx="4">${turns.passes}/${turns.trials}</tspan>` : ""}</text>`;
      return (
        `<g class="row" data-config="${escape(id)}" data-tip="${escape(`${said}|${id}|${passed}${note ? `|${note}` : ""}`)}" tabindex="0" role="img" aria-label="${escape(`${id}: ${said}, ${passed}`)}">` +
        `<rect class="hit" x="0" y="${top}" width="${WIDTH}" height="${ROW}"/>${label}${barTo(end, middle)}${value}</g>`
      );
    })
    .join("");
  return `<figure class="panel"><figcaption>${escape(title)}</figcaption><svg viewBox="0 0 ${WIDTH} ${height}" role="group" aria-label="${escape(`Turns, ${title}`)}">${grid}<line class="axis" x1="${LABEL}" x2="${LABEL}" y1="${TOP}" y2="${bottom}"/>${marks}</svg></figure>`;
}

function panel(title: string, rows: { id: string; rate: Rate | undefined }[]): string {
  const height = TOP + rows.length * ROW + AXIS;
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((tick) => `<line class="grid" x1="${x(tick)}" x2="${x(tick)}" y1="${TOP}" y2="${TOP + rows.length * ROW}"/><text class="tick" x="${x(tick)}" y="${height - 6}" text-anchor="middle">${tick * 100}</text>`)
    .join("");
  const marks = rows
    .map((row, index) => {
      const top = TOP + index * ROW;
      const middle = top + ROW / 2;
      const label = `<text class="name" x="${LABEL - 8}" y="${middle + 4}" text-anchor="end">${escape(fitted(row.id))}</text>`;
      if (!row.rate || row.rate.trials === 0) {
        return `<g class="row" data-config="${escape(row.id)}">${label}<text class="value" x="${x(0) + 6}" y="${middle + 4}">—</text></g>`;
      }
      const value = row.rate.passes / row.rate.trials;
      const { low, high } = wilson(row.rate.passes, row.rate.trials);
      const end = x(value);
      const bar = barTo(end, middle);
      // Twice: the wider one, in the surface's colour, sets it off from the bar it crosses.
      const interval = `d="M${x(low)} ${middle}H${x(high)}M${x(low)} ${middle - 4}V${middle + 4}M${x(high)} ${middle - 4}V${middle + 4}"`;
      const whisker = `<path class="halo" ${interval}/><path class="interval" ${interval}/>`;
      const tip = `${percent(value)}|${row.id}|${row.rate.passes} of ${row.rate.trials} trials passed|95 % interval ${Math.round(low * 100)}–${Math.round(high * 100)} %`;
      return (
        `<g class="row" data-config="${escape(row.id)}" data-tip="${escape(tip)}" tabindex="0" role="img" aria-label="${escape(`${row.id}: ${percent(value)}, ${row.rate.passes} of ${row.rate.trials}, interval ${Math.round(low * 100)} to ${Math.round(high * 100)} %`)}">` +
        `<rect class="hit" x="0" y="${top}" width="${WIDTH}" height="${ROW}"/>${label}${bar}${whisker}` +
        `<text class="value" x="${Math.max(end, x(high)) + 6}" y="${middle + 4}">${percent(value)}</text></g>`
      );
    })
    .join("");
  const table =
    `<details><summary>Table</summary><table><thead><tr><th>Configuration</th><th>Pass rate</th><th>Passed</th><th>95 % interval</th></tr></thead><tbody>` +
    rows
      .map((row) => {
        if (!row.rate || row.rate.trials === 0) return `<tr><td>${escape(row.id)}</td><td>—</td><td>—</td><td>—</td></tr>`;
        const { low, high } = wilson(row.rate.passes, row.rate.trials);
        return `<tr><td>${escape(row.id)}</td><td>${percent(row.rate.passes / row.rate.trials)}</td><td>${row.rate.passes} / ${row.rate.trials}</td><td>${Math.round(low * 100)}–${Math.round(high * 100)} %</td></tr>`;
      })
      .join("") +
    `</tbody></table></details>`;
  return `<figure class="panel"><figcaption>${escape(title)}</figcaption><svg viewBox="0 0 ${WIDTH} ${height}" role="group" aria-label="${escape(title)}">${grid}<line class="axis" x1="${LABEL}" x2="${LABEL}" y1="${TOP}" y2="${TOP + rows.length * ROW}"/>${marks}</svg>${table}</figure>`;
}

const STYLE = `
.viz-root{color-scheme:light;--surface-1:#ffffff;--page:#f9f9f9;--text-primary:#191919;--text-secondary:#666666;--series-1:#257de0;--grid:#e7e7e7;--axis:#c2c2c2;--border:rgba(11,11,11,0.10)}
@media (prefers-color-scheme:dark){:root:where(:not([data-theme="light"])) .viz-root{color-scheme:dark;--surface-1:#191919;--page:#0b0b0b;--text-primary:#efefef;--text-secondary:#9c9c9c;--series-1:#338ced;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,0.10)}}
:root[data-theme="dark"] .viz-root{color-scheme:dark;--surface-1:#191919;--page:#0b0b0b;--text-primary:#efefef;--text-secondary:#9c9c9c;--series-1:#338ced;--grid:#303030;--axis:#474747;--border:rgba(255,255,255,0.10)}
body{margin:0}
.viz-root{background:var(--page);color:var(--text-primary);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;min-height:100vh;box-sizing:border-box}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 4px}
.lede,.note{color:var(--text-secondary);margin:0 0 12px;max-width:72ch}
.grid-panels{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px}
.panel{margin:0;background:var(--surface-1);border:1px solid var(--border);border-radius:8px;padding:12px 12px 8px}
figcaption{font-weight:600;margin-bottom:4px}.legend{margin-top:12px}
svg{width:100%;height:auto;display:block;overflow:visible}
.grid{stroke:var(--grid);stroke-width:1}.axis{stroke:var(--axis);stroke-width:1}
.tick{fill:var(--text-secondary);font-size:10px;font-variant-numeric:tabular-nums}
.name{fill:var(--text-primary);font-size:11px}.value{fill:var(--text-primary);font-size:11px;font-variant-numeric:tabular-nums}
.bar{fill:var(--series-1)}.interval{stroke:var(--text-primary);stroke-width:1.5;fill:none}.halo{stroke:var(--surface-1);stroke-width:4.5;stroke-linecap:square;fill:none}
.part,.failed{fill:var(--text-secondary)}
.hit{fill:transparent}.row{outline:none;cursor:default}
.row.lit .hit{fill:var(--grid)}.row:focus-visible .hit{stroke:var(--text-primary);stroke-width:1}
.dim .row:not(.lit) .bar{opacity:.45}
details{margin-top:6px;color:var(--text-secondary);font-size:12px}summary{cursor:pointer}
table{border-collapse:collapse;margin-top:6px;font-size:12px;color:var(--text-primary)}
th,td{text-align:left;padding:3px 10px 3px 0;border-bottom:1px solid var(--grid);white-space:nowrap}td{font-variant-numeric:tabular-nums}
.wide{background:var(--surface-1);border:1px solid var(--border);border-radius:8px;padding:12px;overflow-x:auto}
.wide table{margin:0;font-size:13px}
#tip{position:fixed;pointer-events:none;background:var(--surface-1);color:var(--text-primary);border:1px solid var(--border);border-radius:6px;padding:6px 8px;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,.15);display:none;max-width:280px}
#tip strong{font-size:14px;display:block}#tip span{display:block;color:var(--text-secondary)}
`;

// Tooltips and cross-panel highlight. Names go in with textContent, never as markup.
const SCRIPT = `
const tip=document.getElementById("tip");const root=document.querySelector(".viz-root");
function light(id){root.classList.toggle("dim",id!==null);for(const row of document.querySelectorAll(".row"))row.classList.toggle("lit",id!==null&&row.dataset.config===id)}
function show(row,cx,cy){const parts=(row.dataset.tip||"").split("|");if(!parts[0])return;tip.replaceChildren();const v=document.createElement("strong");v.textContent=parts[0];tip.append(v);for(const p of parts.slice(1)){const s=document.createElement("span");s.textContent=p;tip.append(s)}tip.style.display="block";const w=tip.offsetWidth,h=tip.offsetHeight;tip.style.left=Math.min(cx+14,innerWidth-w-8)+"px";tip.style.top=Math.min(cy+14,innerHeight-h-8)+"px"}
function hide(){tip.style.display="none";light(null)}
for(const row of document.querySelectorAll(".row")){row.addEventListener("pointermove",e=>{light(row.dataset.config);show(row,e.clientX,e.clientY)});row.addEventListener("pointerleave",hide);row.addEventListener("focus",()=>{light(row.dataset.config);const r=row.getBoundingClientRect();show(row,r.right-120,r.bottom)});row.addEventListener("blur",hide)}
`;

const pairTable = (rows: string[]) =>
  `<div class="wide"><table><thead><tr><th>A</th><th>B</th><th>Common tasks</th><th>A better</th><th>B better</th><th>Equal</th><th>p</th><th>Verdict</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;

/** The whole page. `generatedAt` is shown as given, so the caller decides the clock. */
export function renderHtmlReport(summaries: ConfigSummary[], suiteSize: number, generatedAt: string): string {
  // One order everywhere: best overall first, so a configuration sits on the same row in every panel.
  const ordered = [...summaries].sort((a, b) => {
    const ra = total(a);
    const rb = total(b);
    return (rb.trials ? rb.passes / rb.trials : -1) - (ra.trials ? ra.passes / ra.trials : -1) || a.id.localeCompare(b.id);
  });
  const criteria = Object.keys(CRITERIA) as Criterion[];
  const effort = ordered.map((s) => ({ id: s.id, turns: turnsPerPass(s), note: `${s.turns} turns in all` }));
  const effortPanel = turnsPanel("Turns per passed trial", effort, ticksFor(Math.max(1, ...effort.map(({ turns }) => turns.median ?? 0))));
  const written = ordered.map((s) => ({ id: s.id, turns: outputPerPass(s), note: `${Math.round(s.outputTokens / 1000)}k tokens in all` }));
  const writtenPanel = turnsPanel("Thousand tokens written per passed trial", written, ticksFor(Math.max(1, ...written.map(({ turns }) => turns.median ?? 0))), (value) => `${value}k tokens`);
  const overall = panel("All tasks", ordered.map((s) => ({ id: s.id, rate: total(s) })));
  const byCriterion = criteria.map((c) => panel(`${c} ${CRITERIA[c]}`, ordered.map((s) => ({ id: s.id, rate: s.byCriterion[c] })))).join("");
  const languages = [...new Set(summaries.flatMap((s) => Object.keys(s.byLanguage)))].sort();
  const byLanguage = languages.map((language) => panel(language, ordered.map((s) => ({ id: s.id, rate: s.byLanguage[language] })))).join("");

  const served = ordered
    .map((s) => {
      const context = s.served ? `${s.served.contextWindow ?? "—"} / ${s.served.observed.maxModelLen ?? "unknown"}` : "—";
      return `<tr><td>${escape(s.id)}</td><td>${escape(s.record.model)}</td><td>${escape(s.record.quantization)}</td><td>${escape(s.record.serving?.hardware ?? "—")}</td><td>${escape(s.served?.model ?? "—")}</td><td>${escape(context)}</td><td>${escape(s.served?.observed.toolCalls ?? "—")}</td><td>${s.tasks} / ${suiteSize}</td><td>${s.tasks ? percent(s.consistent / s.tasks) : "—"}</td><td>${s.toolCalls ? percent(s.toolErrors / s.toolCalls) : "—"}</td></tr>`;
    })
    .join("");

  const apart: string[] = [];
  const pairs: string[] = [];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const [a, b] = [ordered[i], ordered[j]];
      const result = pairedComparison(a.taskRates, b.taskRates);
      if (result.tasks === 0) continue;
      const verdict = result.p < 0.05 ? (result.wins > result.losses ? `${a.id} ahead` : `${b.id} ahead`) : "no significant difference";
      (result.p < 0.05 ? apart : pairs).push(`<tr><td>${escape(a.id)}</td><td>${escape(b.id)}</td><td>${result.tasks}</td><td>${result.wins}</td><td>${result.losses}</td><td>${result.ties}</td><td>${result.p < 0.001 ? "&lt; 0.001" : result.p.toFixed(3)}</td><td>${escape(verdict)}</td></tr>`);
    }
  }
  const outdated = summaries.filter((s) => s.outdated > 0);
  const tasks = tasksOf(ordered);
  const ticks = ticksFor(Math.max(1, ...ordered.flatMap((s) => [...s.taskTurns.values()].map((turns) => turns.median ?? 0))));
  const turnsPanels = tasks.map((task) => turnsPanel(task, ordered.map((s) => ({ id: s.id, turns: s.taskTurns.get(task) })), ticks)).join("");
  // Rates over different tasks are no ranking.
  const partial = ordered.filter((s) => s.tasks < suiteSize);
  const turns = tasks
    .map((task) => `<tr><td>${escape(task)}</td>${ordered.map((s) => `<td>${escape(formatTurns(s.taskTurns.get(task)))}</td>`).join("")}</tr>`)
    .join("");

  return ascii(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Model benchmark</title><style>${STYLE}</style></head>
<body><main class="viz-root">
<h1>Model benchmark</h1>
<p class="lede">${summaries.length} configuration${summaries.length === 1 ? "" : "s"}, ${suiteSize} current tasks. Generated ${escape(generatedAt)}. Configurations keep the same row in every panel, best overall first.</p>
${summaries.length === 0 ? `<p class="note">No results yet.</p>` : `
${partial.length ? `<p class="note"><strong>Not every task run:</strong> ${escape(partial.map((s) => `${s.id} (${s.tasks} of ${suiteSize})`).join(", "))}. Their rates are over fewer tasks: compare them task by task, not overall.</p>` : ""}
<div class="grid-panels">${overall}${effortPanel}${writtenPanel}</div>
<p class="note legend"><strong>All tasks:</strong> the bar is the share of trials passed, and the line across its end the margin of uncertainty: the shorter, the surer. Two models whose lines overlap widely are not told apart. <strong>Turns per passed trial:</strong> what a success costs, every reply of the model, failed trials included, for each trial it passed. <strong>Thousand tokens written per passed trial:</strong> the same for what it wrote, its reasoning included: few turns may hide much writing. For both, shorter is better.</p>
<h2>By criterion</h2>
<div class="grid-panels">${byCriterion}</div>
${languages.length ? `<h2>C5 Code, by language</h2><div class="grid-panels">${byLanguage}</div>` : ""}
${turns ? `<h2>Turns</h2><p class="note">${escape(TURNS_NOTE)} Every panel has the same scale.</p><div class="grid-panels">${turnsPanels}</div><details><summary>Table</summary><div class="wide"><table><thead><tr><th>Task</th>${ordered.map((s) => `<th>${escape(s.id)}</th>`).join("")}</tr></thead><tbody>${turns}</tbody></table></div></details>` : ""}
<h2>As served</h2>
<p class="note">What each server showed of itself before its latest run, and how steady each configuration was. Context: what pi planned with / what the server accepts. Tool calls: “structured” is what an agent needs.</p>
<div class="wide"><table><thead><tr><th>Configuration</th><th>Model</th><th>Quantization</th><th>Hardware</th><th>Model as run</th><th>Context</th><th>Tool calls</th><th>Tasks</th><th>Consistent</th><th>Tool errors</th></tr></thead><tbody>${served}</tbody></table></div>
${apart.length + pairs.length ? `<h2>Task by task</h2><p class="note">Each pair compared on the current tasks both ran: tasks each passed more often, and an exact two-sided sign test. ${apart.length ? "First, the pairs it tells apart." : "It tells no pair apart."}</p>${apart.length ? pairTable(apart) : ""}${pairs.length ? `<details><summary>${pairs.length} pair${pairs.length === 1 ? "" : "s"} with no significant difference</summary>${pairTable(pairs)}</details>` : ""}` : ""}
${outdated.length ? `<p class="note">Left out, measured on an earlier version of a task: ${escape(outdated.map((s) => `${s.id} (${s.outdated})`).join(", "))}.</p>` : ""}`}
<div id="tip" role="tooltip"></div>
</main><script>${SCRIPT}</script></body></html>
`);
}
