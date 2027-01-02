import { DIAGRAM, draw } from "../projects.mjs";
import { cat, SHELL } from "../shell.mjs";

export default {
  project: "cooling",
  title: ["Des exigences au schéma", "From requirements to a diagram"],
  text: ["Un schéma draw.io, vérifié, que vous pouvez retoucher à la souris.", "A draw.io diagram, checked, that you can touch up with the mouse."],
  turns: [
    {
      when: /Draw/,
      steps: [
        { tool: [SHELL, { command: cat("requirements.csv") }] },
        ...draw(false),
        { say: `Each block carries its requirement. **REQ-005 is not covered**: with a single pump, the flow stops if it fails.\n\n![Cooling loop](./${DIAGRAM})` },
      ],
    },
  ],
  async play({ page, app, say, ask, point, drag, settled, drawn, wait }) {
    await ask("Draw the cooling loop from requirements.csv.");
    await settled(/is not covered/);
    await drawn("Radiator");
    await say("Chaque bloc porte son exigence, et il en manque une", "Each block carries its requirement, and one is missing");
    await wait(6500);
    await say("Un bloc mal placé ? On le déplace", "A block in the wrong place? Move it");
    await point(app.getByTestId("drawio-block-reply").last().getByRole("button", { name: "Show diagram at full size" }));
    const full = app.getByTestId("drawio-enlarged");
    const drawing = full.getByTestId("drawio-frame").contentFrame();
    await drawing.getByText("Expansion tank").first().waitFor();
    await wait(1500);
    await point(full.getByRole("button", { name: "✎ touch up" }));
    await drawing.locator("[tabindex='-1']").first().waitFor({ state: "attached" });
    await wait(600);
    await drag(drawing.getByText("Expansion tank").first(), { x: 150, y: 0 });
    await wait(1500);
    await point(full.getByRole("button", { name: "✓ save" }));
    await wait(3000);
    await page.keyboard.press("Escape");
    await wait(400);
    await page.keyboard.press("Escape");
    await full.waitFor({ state: "detached" });
  },
};
