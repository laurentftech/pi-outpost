import { PLAN } from "../projects.mjs";
import { SHELL, windows } from "../shell.mjs";

export default {
  project: "cooling",
  title: ["Un planning qui montre ce qui glisse", "A schedule that shows what slips"],
  text: ["Deux versions d'un même planning, comparées : les dates qui ont bougé ressortent.", "Two versions of a schedule, compared: the dates that moved stand out."],
  turns: [
    {
      when: /schedule/,
      steps: [
        { tool: [SHELL, { command: windows ? "Get-Content -TotalCount 8 plans/cooling.json" : "head -8 plans/cooling.json" }] },
        { tool: ["present_structure", { document: PLAN, summary: "Schedule compared with the one of 1 November" }] },
        { say: "The pumps arrive **five weeks later**, and everything that depends on them moves too: the review goes from 9 April to 14 May." },
      ],
    },
  ],
  async play({ page, app, say, ask, point, settled, wait }) {
    await ask("Compare the schedule with the one of 1 November.");
    await settled(/five weeks later/);
    await wait(2500);
    await say("En pointillé, les dates prévues le 1er novembre", "Dashed: the dates planned on 1 November");
    await point(app.getByRole("button", { name: "Show timeline view at full size" }).last());
    await wait(8500);
    await page.keyboard.press("Escape");
    await wait(900);
  },
};
