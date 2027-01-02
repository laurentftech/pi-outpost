import { trial } from "../projects.mjs";
import { SHELL, windows } from "../shell.mjs";

/** The trial's measurements, to hover and filter. */
const TRIAL_PAGE = `<div class="row" id="cells"></div>
<svg id="chart" viewBox="0 0 700 246" role="img" aria-label="Temperature of the three cells during the charge"></svg>
<div id="read" style="font-weight:600;min-height:1.5em">Hover the curves to read the measurements.</div>
<script>
const data = ${JSON.stringify(trial())};
const names = ["Cell 1", "Cell 2", "Cell 3"], colours = ["var(--c1)", "var(--c3)", "var(--c2)"], shown = [true, true, true];
const x = d3.scaleLinear([0, 40], [46, 676]), y = d3.scaleLinear([18, 39], [220, 8]);
const svg = d3.select("#chart");
svg.append("rect").attr("x", x(20)).attr("width", x(24) - x(20)).attr("y", 8).attr("height", 212).attr("fill", "var(--c4)").attr("opacity", 0.16);
svg.append("text").attr("x", x(22)).attr("y", 210).attr("text-anchor", "middle").text("reduced flow");
svg.append("g").attr("transform", "translate(0,220)").call(d3.axisBottom(x).ticks(8).tickFormat((m) => m + " min"));
svg.append("g").attr("transform", "translate(46,0)").call(d3.axisLeft(y).ticks(5).tickFormat((t) => t + " °C"));
svg.append("line").attr("x1", 46).attr("x2", 676).attr("y1", y(35)).attr("y2", y(35)).attr("stroke", "var(--c8)").attr("stroke-width", 2).attr("stroke-dasharray", "7 5");
svg.append("text").attr("x", 52).attr("y", y(35) - 7).style("fill", "var(--c8)").style("font-weight", 600).text("REQ-001 limit: 35 °C");
const lines = names.map((name, cell) => svg.append("path").attr("fill", "none").attr("stroke", colours[cell]).attr("stroke-width", 3).attr("d", d3.line().x((row) => x(row[0])).y((row) => y(row[cell + 1]))(data)));
const rule = svg.append("line").attr("y1", 8).attr("y2", 220).attr("stroke", "var(--muted)").attr("opacity", 0);
names.forEach((name, cell) => {
  const button = d3.select("#cells").append("button").attr("id", "cell" + (cell + 1)).html('<span style="color:' + colours[cell] + '">●</span> ' + name);
  button.on("click", () => { shown[cell] = !shown[cell]; button.style("opacity", shown[cell] ? 1 : 0.4); lines[cell].attr("opacity", shown[cell] ? 1 : 0.08); });
});
svg.on("mousemove", (event) => {
  const row = data[Math.max(0, Math.min(80, Math.round(x.invert(d3.pointer(event)[0]) * 2)))];
  rule.attr("opacity", 1).attr("x1", x(row[0])).attr("x2", x(row[0]));
  document.getElementById("read").textContent = row[0].toFixed(1) + " min · " + names.map((name, cell) => name + ": " + row[cell + 1].toFixed(1) + " °C").join(" · ") + " · flow: " + row[4] + " L/min";
});
</script>`;

export default {
  project: "cooling",
  title: ["Des mesures à explorer", "Measurements to explore"],
  text: ["L'agent lit le fichier d'essai et dessine une page à manipuler, dans la conversation.", "The agent reads the test file and draws a page to play with, in the conversation."],
  turns: [
    {
      when: /fast charge/,
      steps: [
        { tool: [SHELL, { command: windows ? "Import-Csv tests/fast-charge.csv | Sort-Object { [double]$_.cell_3 } | Select-Object -Last 1" : `awk -F, 'NR>1 && $4>m {m=$4; t=$1} END {print "cell 3: max", m, "°C at", t, "min"}' tests/fast-charge.csv` }] },
        { tool: ["present_page", { title: "Fast charge test", html: TRIAL_PAGE }] },
        { say: `**Cell 3** goes over the limit: ${Math.max(...trial().map((row) => row[3])).toFixed(1)} °C, right after the flow drops.` },
      ],
    },
  ],
  async play({ page, app, say, ask, point, sweep, settled, enlarge, pageOf, wait }) {
    await ask("Help me explore the fast charge test.");
    const view = pageOf();
    await view.locator("#chart path").first().waitFor({ timeout: 60_000 });
    await settled(/goes over the limit/);
    await wait(2500);
    await say("On survole la courbe pour lire les valeurs", "Hover the curves to read the values");
    const large = await enlarge();
    const chart = (await large.locator("#chart").boundingBox());
    const at = (share) => ({ x: chart.x + chart.width * share, y: chart.y + chart.height * 0.45 });
    await sweep(at(0.25), at(0.64), 4200);
    await wait(2600);
    await say("On isole la cellule qui dépasse 35 °C", "Keep only the cell that goes over 35 °C");
    await point(large.locator("#cell1"));
    await wait(500);
    await point(large.locator("#cell2"));
    await wait(4200);
    await page.keyboard.press("Escape");
    await app.getByTestId("interactive-page-large").waitFor({ state: "detached" });
    await wait(500);
  },
};
