/** What the model says and does in the product demo (record.mts). */
import path from "node:path";
import { scriptedModel } from "./model.mjs";

// The shell the agent has: PowerShell on Windows, bash elsewhere.
const windows = process.platform === "win32";
const SHELL = windows ? "powershell" : "bash";
/** A file of the demo's home (world.mts), which `HOME` names on every platform. */
const beside = (...names) => path.join(process.env.HOME, ...names);

const FORECAST = "https://marine-api.open-meteo.com/v1/marine?latitude=47.6&longitude=-3.1&current=wave_height";

const BEFORE = `Here is how a ticket is sold today.

\`\`\`mermaid
flowchart LR
  P([Passenger]) --> K[Ticket kiosk]
  K --> F[Fares]
  K --> T[Timetable]
  K --> S[(Sales)]
  S --> B[Boarding gate]
  classDef app fill:#dbeafe,stroke:#2563eb,color:#172554
  classDef store fill:#fef3c7,stroke:#b45309,color:#451a03
  class K,F,T,B app
  class S store
\`\`\``;

const AFTER = `Read. Sailings can now follow the tide, with one new link.

\`\`\`mermaid
flowchart LR
  P([Passenger]) --> K[Ticket kiosk]
  K --> F[Fares]
  K --> T[Timetable]
  W{{Tide tables}} ==> T
  K --> S[(Sales)]
  S --> B[Boarding gate]
  classDef app fill:#dbeafe,stroke:#2563eb,color:#172554
  classDef store fill:#fef3c7,stroke:#b45309,color:#451a03
  classDef added fill:#bbf7d0,stroke:#15803d,stroke-width:3px,color:#052e16
  class K,F,T,B app
  class S store
  class W added
\`\`\``;

/** The day of the tide tables, and what sails when the ferry needs more or less water. */
const TIDE_PAGE = `<div class="row">
  <label>Water the ferry needs <input id="need" type="range" min="1" max="4" step="0.1" value="2.5"> <output id="said"></output></label>
</div>
<svg id="day" viewBox="0 0 680 270" role="img" aria-label="Height of the water during the day, and the departures"></svg>
<div class="legend"><span style="color:var(--c1)">● water</span><span style="color:var(--c3)">● sails</span><span style="color:var(--c8)">● waits for the tide</span></div>
<script>
const sailings = [["07:10", 7.17], ["09:40", 9.67], ["13:05", 13.08], ["17:30", 17.5]];
const water = (hour) => 2.9 + 1.8 * Math.cos((2 * Math.PI * (hour - 6.68)) / 12.4);
const x = d3.scaleLinear([5, 20], [44, 652]), y = d3.scaleLinear([0, 5.4], [236, 10]);
const svg = d3.select("#day"), hours = d3.range(5, 20.05, 0.1);
svg.append("g").attr("transform", "translate(0,236)").call(d3.axisBottom(x).ticks(8).tickFormat((hour) => hour + ":00"));
svg.append("g").attr("transform", "translate(44,0)").call(d3.axisLeft(y).ticks(5).tickFormat((height) => height + " m"));
svg.append("path").attr("fill", "var(--c1)").attr("opacity", 0.14).attr("d", d3.area().x(x).y0(236).y1((hour) => y(water(hour)))(hours));
svg.append("path").attr("fill", "none").attr("stroke", "var(--c1)").attr("stroke-width", 2.5).attr("d", d3.line().x(x).y((hour) => y(water(hour)))(hours));
const limit = svg.append("line").attr("x1", 44).attr("x2", 652).attr("stroke", "var(--fg)").attr("stroke-dasharray", "6 5");
const boats = svg.append("g").selectAll("g").data(sailings).join("g").attr("transform", ([, hour]) => "translate(" + x(hour) + "," + y(water(hour)) + ")");
boats.append("circle").attr("r", 8).attr("stroke", "var(--bg)").attr("stroke-width", 2);
boats.append("text").attr("y", -15).attr("text-anchor", "middle").style("font-weight", 600).attr("stroke", "var(--bg)").attr("stroke-width", 5).attr("paint-order", "stroke").text(([time]) => time);
function draw() {
  const need = +document.getElementById("need").value;
  document.getElementById("said").textContent = need.toFixed(1) + " m — " + sailings.filter(([, hour]) => water(hour) >= need).length + " of 4 sail";
  limit.attr("y1", y(need)).attr("y2", y(need));
  boats.select("circle").attr("fill", ([, hour]) => (water(hour) >= need ? "var(--c3)" : "var(--c8)"));
}
document.getElementById("need").addEventListener("input", draw);
draw();
</script>`;

/** For each prompt, the steps of the turn: a tool call with its introduction, or the closing words. */
const TURNS = [
  { when: /draw/i, steps: [{ tool: [SHELL, { command: windows ? "Get-Content src/*.js" : "cat src/*.js" }] }, { say: BEFORE }] },
  {
    when: /tides/,
    steps: [
      { tool: ["run_with_grant", { command: `${windows ? "Get-Content -TotalCount 4" : "head -4"} ${beside("tides", "december.csv")}`, reason: "The tide tables are outside this project. I only need to read them.", directories: [{ path: beside("tides"), access: "read" }] }] },
      { say: AFTER },
    ],
  },
  {
    when: /slider/,
    steps: [{ tool: ["present_page", { title: "Which ferries sail on 12 December", html: TIDE_PAGE }] }, { say: "At 2.5 m, only the **13:05** has to wait. Move the slider to try another boat." }],
  },
  {
    when: /SSH/,
    // What the file holds, not what the folder lists: names can be seen on Windows (docs/sandboxing.md)
    steps: [{ tool: [SHELL, { command: `${windows ? "Get-Content" : "cat"} ${beside(".ssh", "id_ed25519")}` }] }, { say: "The operating system refused. My commands are confined to this project, so your keys stay out of reach." }],
  },
  {
    when: /sea/,
    steps: [
      { tool: [SHELL, { command: `${windows ? "curl.exe --ssl-revoke-best-effort" : "curl"} -s "${FORECAST}"` }] },
      { say: (result) => `Waves reach **${JSON.parse(result.match(/\{.*\}/s)[0]).current.wave_height} m** right now.` },
    ],
  },
];

export default scriptedModel(TURNS);
