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
