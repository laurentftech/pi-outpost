/**
 * A scene with a tool that is not pi-outpost's: an MCP server that searches documents. Copy this directory to
 * ../own, which git ignores, to start your own scenes, then:
 * `npx tsx scripts/demo/forum/record.mts --scenes scripts/demo/forum/own --only 75`.
 */
import path from "node:path";

export default {
  // A project of ../projects.mjs, or your own: { name, commit, files: { "README.md": "…" } }.
  project: "cooling",
  title: ["Vos documents, grâce à un serveur MCP", "Your documents, through an MCP server"],
  text: ["L'agent cherche dans vos normes et cite ses sources.", "The agent searches your standards and quotes its sources."],
  // `direct`: the model calls the tool by its name, mcp__<server>__<tool>.
  mcpServers: { documents: { command: process.execPath, args: [path.join(import.meta.dirname, "documents-server.mjs")], exposure: "direct" } },
  // What the model does when the prompt matches: one step per answer. The tools and their results are real.
  turns: [
    {
      when: /standards/,
      steps: [
        { tool: ["mcp__documents__search", { question: "What flow shall the cooling loop keep after the loss of one pump?" }] },
        { say: "After the loss of a pump, the loop must keep **at least 60 % of its flow** (Cooling guide, 4.2)." },
      ],
    },
  ],
  // What the visitor sees. `app` is the application (a Playwright frame); the other gestures are in ../record.mts, `handsOf`.
  async play({ app, say, ask, point, settled, wait }) {
    await ask("What do our standards say about the loss of a pump?");
    await settled(/at least 60 % of its flow/);
    await say("La réponse, et la norme d'où elle vient", "The answer, and the standard it comes from");
    await wait(3000);
    await point(app.getByText("documents/search").last());
    await app.getByText(/\[Cooling guide, 4\.2\]/).last().waitFor();
    await say("Ce que l'outil a trouvé dans les documents", "What the tool found in the documents");
    await wait(5000);
  },
};
