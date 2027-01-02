export default {
  project: "purchasing",
  // It goes on from the scene before, with the same file open.
  continues: true,
  title: ["Vous gardez la main", "You stay in charge"],
  text: ["Le processus se corrige directement dans la page. L'agent propose, une personne décide.", "Correct the process right in the page. The agent proposes, a person decides."],
  async play({ app, say, point, wait }) {
    const viewer = app.getByTestId("file-bpmn");
    await say("Qui contrôle la livraison ? Une personne : on le corrige", "Who checks the delivery? A person: we correct it");
    await point(viewer.getByRole("button", { name: "✎ touch up" }));
    await viewer.locator(".djs-palette").waitFor();
    await wait(1500);
    await point(viewer.locator('.djs-context-pad [data-action="replace"]'));
    await wait(1500);
    await point(viewer.locator(".djs-popup").getByText("User task", { exact: true }));
    await wait(2200);
    await say("Le fichier BPMN reste standard, lisible par vos autres outils", "The BPMN file stays standard: your other tools can read it");
    await point(viewer.getByRole("button", { name: "✓ save" }));
    await viewer.getByText("touching up").waitFor();
    await wait(4500);
  },
};
