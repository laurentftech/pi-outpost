import { SHELL } from "../shell.mjs";

const STUDY = "studies/sensitivity.mjs";
/** The model of the study, in the script the agent runs and in the page it draws: the same lines. */
const MODEL = `const cp = 3500; // J/(kg·K), water-glycol
const tmax = ({ air, P, flow, UA, R }) => air + P / UA + P / (2 * (flow / 60) * cp) + P * R;
const base = { air: 20, P: 6000, flow: 12, UA: 900, R: 0.0004 };
const spread = { air: 5, P: 1200, flow: 2.4, UA: 180, R: 0.00008 };`;
const STUDY_SCRIPT = `// Sensitivity study: one parameter at a time, around the nominal point
${MODEL}
console.log("nominal:", tmax(base).toFixed(1), "°C");
for (const name in base) {
  const [low, high] = [-1, 1].map((sign) => tmax({ ...base, [name]: base[name] + sign * spread[name] }));
  console.log(name.padEnd(6), low.toFixed(1).padStart(6), high.toFixed(1).padStart(6), " spread", Math.abs(high - low).toFixed(1), "°C");
}
`;
const STUDY_PAGE = `<p>Maximum temperature: $T_{max} = T_{air} + \\frac{P}{UA} + \\frac{P}{2\\,\\dot{m}\\,c_p} + P\\,R$</p>
<div id="controls" style="display:grid;grid-template-columns:1fr 1fr;gap:4px 28px"></div>
<div id="result" style="font-size:21px;font-weight:700"></div>
<svg id="tornado" viewBox="0 0 700 214" role="img" aria-label="Effect of each parameter on the maximum temperature"></svg>
<script>
${MODEL}
const names = { air: "Air temperature", P: "Power", flow: "Flow", UA: "Radiator", R: "Thermal contact" };
const now = { ...base };
const sliders = [["air", 10, 30, 0.5, (v) => v + " °C"], ["P", 3000, 9000, 100, (v) => v / 1000 + " kW"], ["flow", 6, 18, 0.5, (v) => v + " L/min"], ["UA", 300, 1500, 20, (v) => v + " W/K"]];
for (const [key, min, max, step, say] of sliders) {
  const label = d3.select("#controls").append("label").style("display", "grid").style("grid-template-columns", "132px 1fr 72px");
  label.append("span").text(names[key]);
  const slider = label.append("input").attr("type", "range").attr("id", key).attr("min", min).attr("max", max).attr("step", step).property("value", now[key]).style("width", "100%");
  const output = label.append("output").text(say(now[key]));
  slider.on("input", () => { now[key] = +slider.property("value"); output.text(say(now[key])); draw(); });
}
const svg = d3.select("#tornado"), x = d3.scaleLinear([22, 46], [150, 676]);
svg.append("g").attr("transform", "translate(0,186)").call(d3.axisBottom(x).ticks(8).tickFormat((t) => t + " °C"));
svg.append("line").attr("x1", x(35)).attr("x2", x(35)).attr("y1", 0).attr("y2", 186).attr("stroke", "var(--c8)").attr("stroke-width", 2).attr("stroke-dasharray", "7 5");
const limit = svg.append("text").attr("x", x(35) + 6).attr("y", 180).attr("stroke", "var(--bg)").attr("stroke-width", 5).attr("paint-order", "stroke").style("fill", "var(--c8)").style("font-weight", 600).text("35 °C limit");
const middle = svg.append("line").attr("y1", 0).attr("y2", 186).attr("stroke", "var(--fg)").attr("stroke-width", 2);
const rows = svg.append("g").selectAll("g").data(Object.keys(names)).join("g").attr("transform", (d, i) => "translate(0," + (6 + i * 33) + ")");
rows.append("text").attr("x", 140).attr("y", 18).attr("text-anchor", "end").text((key) => names[key]);
rows.append("rect").attr("class", "low").attr("height", 25).attr("fill", "var(--c1)");
rows.append("rect").attr("class", "high").attr("height", 25).attr("fill", "var(--c2)");
limit.raise();
const at = (t) => x(Math.max(22, Math.min(46, t)));
function draw() {
  const t = tmax(now), ok = t <= 35;
  d3.select("#result").style("color", ok ? "var(--c6)" : "var(--c8)").text("T max = " + t.toFixed(1) + " °C: " + (ok ? "requirement met" : "above the limit"));
  middle.attr("x1", at(t)).attr("x2", at(t));
  rows.each(function (key) {
    const ends = [-1, 1].map((sign) => tmax({ ...now, [key]: now[key] + sign * spread[key] })).sort((a, b) => a - b);
    d3.select(this).select(".low").attr("x", at(ends[0])).attr("width", at(t) - at(ends[0]));
    d3.select(this).select(".high").attr("x", at(t)).attr("width", at(ends[1]) - at(t));
  });
}
draw();
</script>`;

export default {
  project: "cooling",
  title: ["Une étude de sensibilité", "A sensitivity study"],
  text: ["Quel paramètre compte le plus ? L'agent écrit le calcul, l'exécute et rend le résultat manipulable.", "Which parameter matters most? The agent writes the calculation, runs it, and lets you play with the result."],
  turns: [
    {
      when: /sensitivity/,
      steps: [
        { tool: ["write", { path: STUDY, content: STUDY_SCRIPT }] },
        { tool: [SHELL, { command: `node ${STUDY}` }] },
        { tool: ["present_page", { title: "Sensitivity of the maximum temperature", html: STUDY_PAGE }] },
        { say: "**Air temperature** and **power** dominate. The flow matters less than the radiator." },
      ],
    },
  ],
  async play({ page, app, say, ask, slide, settled, enlarge, pageOf, wait }) {
    await ask("Run a sensitivity study of the cells' maximum temperature.");
    const view = pageOf();
    await view.locator("#tornado rect").first().waitFor({ timeout: 60_000 });
    await settled(/dominate/);
    await say("Les barres les plus longues : les paramètres qui comptent", "The longest bars: the parameters that matter");
    await wait(2500);
    const large = await enlarge();
    await wait(5000);
    await say("Et s'il fait 25 °C dehors ? La limite est dépassée", "What if it is 25 °C outside? Over the limit");
    await slide(large.locator("#air"), 25);
    await large.getByText("above the limit").waitFor();
    await wait(3600);
    await say("Plus de débit ne suffit pas", "More flow is not enough");
    await slide(large.locator("#flow"), 17.5);
    await large.getByText("above the limit").waitFor();
    await wait(3600);
    await say("Un radiateur plus grand, si", "A larger radiator does the job");
    await slide(large.locator("#UA"), 1380);
    await large.getByText("requirement met").waitFor();
    await wait(5500);
    await page.keyboard.press("Escape");
    await app.getByTestId("interactive-page-large").waitFor({ state: "detached" });
    await wait(500);
  },
};
