/** The projects the forum film is played in, and what several scenes share. */
import { diagram } from "../engineering-agent.mjs";
import { NOTES } from "../requirements-agent.mjs";

export const DIAGRAM = "diagrams/cooling.drawio";
/** What the model does to draw the loop, with or without its second pump. */
export const draw = (backup) => [{ tool: ["write", { path: DIAGRAM, content: diagram(backup) }] }, { tool: ["drawio_check", { path: DIAGRAM }] }];

const MEETING = `# Purchasing meeting, 12 December

Anyone can ask for a purchase, with a quote attached. The manager says yes or no to each one.

Above 1,000 euros, finance has to agree as well.

Once it is approved, we order within two days.

Nobody pays an invoice before the delivery has been checked.
`;

const REQUIREMENTS_CSV = `id,requirement,component
REQ-001,Keep the cells between 15 and 35 °C,Cold plate
REQ-002,Remove 6 kW,Radiator
REQ-003,Deliver a flow of 12 L/min,Pump
REQ-004,Measure the temperature every 100 ms,Sensor
REQ-005,Keep the flow after the loss of a pump,
`;

/** A fast charge, every half minute: the flow drops for four minutes, and the third cell passes 35 °C. */
export const trial = () => {
  const cells = [20.4, 20.1, 20.7];
  const rows = [];
  for (let step = 0; step <= 80; step++) {
    const minute = step / 2;
    const flow = minute >= 20 && minute < 24 ? 5.5 : 12;
    rows.push([minute, ...cells.map((cell) => Number(cell.toFixed(1))), flow]);
    for (const [cell, offset] of [-1, -1.8, 1.2].entries()) cells[cell] += ((29.1 + (4.29 * 12) / flow + offset - cells[cell]) * 0.5) / 6;
  }
  return rows;
};
const TRIAL_CSV = `minute,cell_1,cell_2,cell_3,flow_l_min\n${trial().map((row) => row.join(",")).join("\n")}\n`;

const activity = (id, kind, start, end, label, previous) => ({ type: "activity", id, kind, start, end, label, ...(previous && { previous }) });
export const PLAN = `${JSON.stringify({
  schema: "urn:structured-exchange:3",
  kind: "timeline",
  data: {
    title: "Cooling loop: from plan to test bench",
    comparedTo: { label: "Schedule of 1 November", date: "2026-11-01" },
    time: { start: "2026-12-01", end: "2027-05-31", scale: "month" },
    rows: [
      { type: "task", id: "study", label: "Study", items: [activity("thermal", "Design office", "2026-12-07", "2027-01-22", "Thermal study")] },
      { type: "task", id: "pumps", label: "Pumps", items: [
        activity("supply", "Supplier", "2027-01-25", "2027-03-05", "Procurement", { start: "2026-12-14", end: "2027-01-29" }),
        { type: "milestone", id: "received", date: "2027-03-12", kind: "Delivery", label: "Received", previous: { date: "2027-02-05" } },
      ] },
      { type: "task", id: "backup", label: "Backup pump", role: "added", items: [activity("px40", "Design office", "2027-01-18", "2027-02-19", "PX-40 integration")] },
      { type: "task", id: "bench", label: "Test bench", items: [
        activity("assembly", "Workshop", "2027-03-15", "2027-04-09", "Assembly", { start: "2027-02-08", end: "2027-03-05" }),
        activity("charge", "Tests", "2027-04-12", "2027-05-07", "Fast charge", { start: "2027-03-08", end: "2027-04-02" }),
      ] },
      { type: "task", id: "review", label: "Review", items: [{ type: "milestone", id: "approved", date: "2027-05-14", kind: "Review", label: "Design approved", previous: { date: "2027-04-09" } }] },
    ],
    dependencies: [
      { from: "thermal", to: "supply" },
      { from: "received", to: "assembly" },
      { from: "assembly", to: "charge" },
      { from: "charge", to: "approved" },
    ],
  },
}, null, 2)}\n`;

/** By name: the directory read on screen, its files, and those beside it, outside the sandbox. */
export const PROJECTS = {
  purchasing: {
    name: "purchasing",
    commit: "Notes of the purchasing meeting",
    files: { "README.md": "# Purchasing\n\nNotes, requirements and processes of the purchasing team.\n", [NOTES]: MEETING },
  },
  cooling: {
    name: "battery-cooling",
    commit: "Requirements of the cooling loop",
    files: {
      "README.md": "# Battery cooling\n\nRequirements, diagrams, tests and schedule of the loop.\n",
      "requirements.csv": REQUIREMENTS_CSV,
      "tests/fast-charge.csv": TRIAL_CSV,
      "plans/cooling.json": PLAN,
    },
    outside: {
      "suppliers/pump-PX40.csv": "reference,flow_l_min,voltage_v\nPX-40,12,24\n",
      "other-client/contract.txt": "Made-up file.\n",
    },
  },
};
