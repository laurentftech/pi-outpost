import { NOTES, procedure, PROCEDURE, requirements, REQUIREMENTS } from "../../requirements-agent.mjs";
import { cat, SHELL } from "../shell.mjs";

export default {
  project: "purchasing",
  title: ["Des notes de réunion aux exigences", "From meeting notes to requirements"],
  text: ["L'agent lit un texte libre. Il en tire des exigences et un processus BPMN.", "The agent reads free text. It draws requirements and a BPMN process from it."],
  turns: [
    {
      when: /notes/,
      steps: [
        { tool: [SHELL, { command: cat(NOTES) }] },
        { tool: ["write", { path: PROCEDURE, content: procedure }] },
        { tool: ["bpmn_check", { path: PROCEDURE }] },
        { tool: ["write", { path: REQUIREMENTS, content: requirements }] },
        { tool: ["present_structure", { document: requirements, summary: "Requirements from the notes, each with its quote and its BPMN step" }] },
        { say: "Five requirements, each with its quote and linked to a step. **REQ-5 needs your answer**: who checks the delivery, a person or the system?" },
      ],
    },
  ],
  async prepare({ app }) {
    const folder = app.getByText("notes", { exact: true });
    if (!(await folder.isVisible())) await app.getByTitle("Show files").click();
    await folder.click();
    await app.getByText("purchasing-meeting.md", { exact: true }).dblclick();
    await app.getByText(/Nobody pays an invoice/).waitFor();
  },
  async play({ page, app, say, ask, point, settled, wait }) {
    await say("Le point de départ : des notes, en texte libre", "It starts from notes, in free text");
    await wait(5000);
    await say("On demande des exigences et un processus", "We ask for requirements and a process");
    await ask("Turn these notes into requirements and a BPMN process.");
    await point(app.getByRole("button", { name: /^conversation/ }));
    await settled(/needs your answer/);
    await say("Cinq exigences et un processus, écrits et vérifiés", "Five requirements and a process, written and checked");
    await wait(1500);
    await point(app.getByRole("button", { name: "Show table view at full size" }).last());
    await wait(6000);
    await page.keyboard.press("Escape");
    await wait(1000);
    await say("Chaque exigence cite les notes et mène à son étape", "Each requirement quotes the notes and leads to its step");
    const row = app.getByRole("row", { name: /REQ-5/ }).last();
    await point(row.getByTestId("structured-enrichment").locator("summary"));
    await wait(4200);
    await point(row.getByRole("button", { name: "processes/purchasing.bpmn#Check" }));
    await app.getByTestId("file-bpmn").getByTestId("bpmn-inspector").getByText(/REQ-5:/).waitFor();
    await wait(6000);
  },
};
