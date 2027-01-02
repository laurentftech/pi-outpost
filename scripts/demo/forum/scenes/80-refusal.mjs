import { DIAGRAM } from "../projects.mjs";
import { beside, cat, SHELL, windows } from "../shell.mjs";

export default {
  project: "cooling",
  title: ["Sans votre accord, rien ne passe", "Without your permission, nothing gets through"],
  text: ["Ce n'est pas une consigne donnée au modèle : c'est le système d'exploitation qui bloque.", "This is not an instruction given to the model: the operating system blocks it."],
  turns: [
    {
      when: /contract/,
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
  ],
  async play({ app, say, ask, point, settled, wait }) {
    await say("Le dossier d'un autre client ?", "Another client's folder?");
    await ask("Summarise ~/other-client/contract.txt.");
    await settled(/system refused/);
    await point(app.getByText(/^(?:cat|Get-Content) .*contract\.txt$/).last());
    await app.getByText(/Operation not permitted|is denied|refusé/).last().waitFor();
    await say("Lecture refusée par le système", "The system refuses to read it");
    await wait(5000);
    await say("Envoyer le schéma à un site de conversion ?", "Send the diagram to a conversion site?");
    await ask("Convert the diagram to PDF.");
    const refuse = app.getByRole("button", { name: "Refuse", exact: true });
    await refuse.waitFor();
    await wait(4500);
    await point(refuse);
    await settled(/never left/);
    await say("Refusé : rien n'est sorti de l'ordinateur", "Refused: nothing left the computer");
    await wait(4500);
  },
};
