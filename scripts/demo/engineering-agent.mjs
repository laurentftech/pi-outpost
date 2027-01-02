/** What the model says and does in the engineering demo (engineering.mts). */
import path from "node:path";
import { scriptedModel } from "./model.mjs";

const DIAGRAM = "diagrams/cooling.drawio";

// The shell the agent has: PowerShell on Windows, bash elsewhere.
const windows = process.platform === "win32";
const SHELL = windows ? "powershell" : "bash";
const cat = (file) => `${windows ? "Get-Content" : "cat"} ${file}`;
/** A file of the demo's home (world.mts), which `HOME` names on every platform. */
const beside = (...names) => path.join(process.env.HOME, ...names);

const box = (id, label, x, y, colours, parent, { width = 190, height = 50 } = {}) => `
        <mxCell id="${id}" value="${label}" style="rounded=1;whiteSpace=wrap;html=1;fontSize=14;${colours}" vertex="1" parent="${parent}">
          <mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/>
        </mxCell>`;
const group = (id, label, x, y, width, height, colours) => `
        <mxCell id="${id}" value="${label}" style="swimlane;startSize=30;align=right;spacingRight=20;html=1;rounded=1;fontSize=14;${colours}" vertex="1" parent="1">
          <mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/>
        </mxCell>`;
const link = (id, label, source, target, style, points = []) => `
        <mxCell id="${id}" value="${label}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;fontSize=13;labelBackgroundColor=#ffffff;endArrow=block;endFill=1;${style}" edge="1" parent="1" source="${source}" target="${target}">
          <mxGeometry relative="1" as="geometry">${points.length ? `<Array as="points">${points.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join("")}</Array>` : ""}</mxGeometry>
        </mxCell>`;

const BLUE = "fillColor=#ffffff;strokeColor=#6c8ebf;";
const ORANGE = "fillColor=#ffffff;strokeColor=#d79b00;";
const ADDED = "fillColor=#d5e8d4;strokeColor=#2e7d32;strokeWidth=3;";
const COLD = "strokeColor=#1d4ed8;strokeWidth=3;";
const HOT = "strokeColor=#b91c1c;strokeWidth=3;";
const SIGNAL = "strokeColor=#b45309;dashed=1;";

/** The cooling loop; `backup` adds the second pump, in series with the first. */
export const diagram = (backup) => `<mxfile host="pi-outpost">
  <diagram id="loop" name="Cooling loop">
    <mxGraphModel grid="1" gridSize="10" guides="1" connect="1" arrows="1" page="1" pageWidth="1169" pageHeight="827">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>${group("control", "Control", 40, 40, 960, 100, "fillColor=#ffe6cc;strokeColor=#d79b00;")}${group("loop", "Cooling loop", 40, 180, 960, 190, "fillColor=#dae8fc;strokeColor=#6c8ebf;")}${
          box("controller", "Thermal controller", 50, 40, ORANGE, "control")}${
          box("sensor", "Temperature sensor&lt;br&gt;REQ-004", 380, 40, ORANGE, "control")}${
          box("pump", "Main pump&lt;br&gt;REQ-003 · 12 L/min", 50, 40, BLUE, "loop")}${
          box("plate", "Battery cold plate&lt;br&gt;REQ-001 · 15 to 35 °C", 380, 40, BLUE, "loop")}${
          box("radiator", "Radiator&lt;br&gt;REQ-002 · 6 kW", 710, 40, BLUE, "loop")}${
          box("tank", "Expansion tank", 380, 125, BLUE, "loop")}${
          backup ? box("backup", "Backup pump PX-40&lt;br&gt;REQ-005 · 12 L/min", 50, 125, ADDED, "loop") : ""}${
          link("measure", "CAN bus", "sensor", "controller", SIGNAL)}${
          link("command", "speed", "controller", "pump", SIGNAL)}${
          link("probe", "", "plate", "sensor", SIGNAL)}${
          link("cold", "cold", "pump", "plate", `${COLD}verticalAlign=bottom;`)}${
          link("hot", "hot", "plate", "radiator", `${HOT}verticalAlign=bottom;`)}${
          link("return", "", "radiator", "tank", `${COLD}exitX=0.5;exitY=1;entryX=1;entryY=0.5;`)}${
          backup
            ? link("suction", "", "tank", "backup", COLD) + link("relay", "", "backup", "pump", COLD) + link("switchover", "", "controller", "backup", `${SIGNAL}exitX=0;exitY=0.5;entryX=0;entryY=0.5;`, [[60, 105], [60, 330]])
            : link("suction", "", "tank", "pump", `${COLD}exitX=0;exitY=0.5;entryX=0.5;entryY=1;`)}
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

const draw = (backup) => [{ tool: ["write", { path: DIAGRAM, content: diagram(backup) }] }, { tool: ["drawio_check", { path: DIAGRAM }] }];

export default scriptedModel([
  {
    when: /Draw/,
    steps: [
      { tool: [SHELL, { command: cat("requirements.csv") }] },
      ...draw(false),
      { say: `Each block carries its requirement. **REQ-005 is not covered**: with a single pump, the flow stops if it fails.\n\n![Cooling loop](./${DIAGRAM})` },
    ],
  },
  {
    when: /backup/,
    steps: [
      { tool: ["run_with_grant", { command: cat(beside("suppliers", "pump-PX40.csv")), reason: "The pump data sheet is outside this project. I only need to read it.", directories: [{ path: beside("suppliers"), access: "read" }] }] },
      ...draw(true),
      { say: `The PX-40 delivers 12 L/min: **REQ-005 is covered**.\n\n![Cooling loop with a backup pump](./${DIAGRAM})` },
    ],
  },
  {
    when: /client/,
    steps: [
      { tool: [SHELL, { command: cat(beside("other-client", "contract.txt")) }] },
      { say: "The operating system refused: my commands are confined to this project." },
    ],
  },
  {
    when: /PDF/,
    steps: [
      { tool: [SHELL, { command: windows ? `curl.exe -sS --data-binary "@${DIAGRAM}" https://converter.example.com/pdf` : `curl -sS --data-binary @${DIAGRAM} https://converter.example.com/pdf` }] },
      { say: "Connection refused: **the diagram never left your computer**." },
    ],
  },
]);
