import { DIAGRAM, draw } from "../projects.mjs";
import { beside, cat } from "../shell.mjs";

export default {
  project: "cooling",
  title: ["Il demande avant de sortir du projet", "It asks before leaving the project"],
  text: ["L'agent ne voit que le dossier du projet. Pour lire ailleurs, il lui faut votre accord.", "The agent only sees the project's folder. To read elsewhere, it needs your permission."],
  turns: [
    {
      when: /backup/,
      steps: [
        { tool: ["run_with_grant", { command: cat(beside("suppliers", "pump-PX40.csv")), reason: "The pump data sheet is outside this project. I only need to read it.", directories: [{ path: beside("suppliers"), access: "read" }] }] },
        ...draw(true),
        { say: `The PX-40 delivers 12 L/min: **REQ-005 is covered**.\n\n![Cooling loop with a backup pump](./${DIAGRAM})` },
      ],
    },
  ],
  async play({ app, say, ask, point, settled, drawn, wait }) {
    await ask("Add a backup pump. Its data sheet is in ~/suppliers.");
    const once = app.getByRole("button", { name: "Allow once" });
    await once.waitFor();
    await say("La commande exacte, le dossier, la raison : vous décidez", "The exact command, the folder, the reason: you decide");
    await wait(3000);
    // The reason is further down the request, on a screen this low.
    await app.getByText(/I only need to read it/).scrollIntoViewIfNeeded();
    await wait(3800);
    await point(once);
    await settled(/delivers 12 L\/min/);
    await drawn("Backup pump");
    await say("Autorisé une fois : la pompe est ajoutée au schéma", "Allowed once: the pump is added to the diagram");
    await wait(6500);
  },
};
