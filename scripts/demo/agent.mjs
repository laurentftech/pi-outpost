/**
 * The scripted model behind the product demo. Only its words and its choice of tools are written here:
 * every tool it calls is the real one, and what the tools answer is what the demo shows.
 */
import { homedir } from "node:os";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const usage = { input: 8200, output: 640, cacheRead: 0, cacheWrite: 0, totalTokens: 8840, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(" "));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  { when: /draw/i, steps: [{ tool: ["bash", { command: "cat src/*.js" }] }, { say: BEFORE }] },
  {
    when: /tides/,
    steps: [
      { tool: ["run_with_grant", { command: `head -4 ${homedir()}/tides/december.csv`, reason: "The tide tables are outside this project. I only need to read them.", directories: [{ path: `${homedir()}/tides`, access: "read" }] }] },
      { say: AFTER },
    ],
  },
  {
    when: /ssh/,
    steps: [{ tool: ["bash", { command: `ls ${homedir()}/.ssh` }] }, { say: "The operating system refused. My commands are confined to this project, so your keys stay out of reach." }],
  },
  {
    when: /sea/,
    steps: [
      { tool: ["bash", { command: `curl -s "${FORECAST}"` }] },
      { say: (result) => `Waves reach **${JSON.parse(result.match(/\{.*\}/s)[0]).current.wave_height} m** right now.` },
    ],
  },
];

function stream(model, context) {
  const out = createAssistantMessageEventStream();
  const messages = context.messages ?? [];
  const asked = messages.findLastIndex((item) => item.role === "user");
  const prompt = textOf(messages[asked]?.content);
  const turn = TURNS.find(({ when }) => when.test(prompt)) ?? { steps: [{ say: "Ready." }] };
  const step = turn.steps[messages.slice(asked).filter((item) => item.role === "assistant").length] ?? { say: "Done." };
  const { tool } = step;
  const say = typeof step.say === "function" ? step.say(textOf(messages.at(-1).content)) : step.say;
  const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now(), content: [], stopReason: tool ? "toolUse" : "stop" };
  void (async () => {
    await wait(500);
    out.push({ type: "start", partial: message });
    if (say) {
      const part = { type: "text", text: "" };
      message.content.push(part);
      out.push({ type: "text_start", contentIndex: 0, partial: message });
      for (const delta of say.match(/\S+\s*/g)) {
        part.text += delta;
        out.push({ type: "text_delta", contentIndex: 0, delta, partial: message });
        await wait(say.includes("```") ? 18 : 45);
      }
      out.push({ type: "text_end", contentIndex: 0, content: part.text, partial: message });
    }
    if (tool) {
      const call = { type: "toolCall", id: `call-${Date.now()}`, name: tool[0], arguments: tool[1] };
      const contentIndex = message.content.push(call) - 1;
      out.push({ type: "toolcall_start", contentIndex, partial: message });
      out.push({ type: "toolcall_end", contentIndex, toolCall: call, partial: message });
    }
    out.push({ type: "done", reason: message.stopReason, message });
  })();
  return out;
}

export default function (pi) {
  pi.registerProvider("demo", {
    baseUrl: "http://127.0.0.1",
    apiKey: "demo",
    api: "demo-api",
    models: [{ id: "scripted-model", name: "Scripted model", reasoning: true, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 }],
    streamSimple: stream,
  });
}
