/** The cards around the scenes: one before, and those after. Each text in French, then in English; `commands` are what to type, and where. */
export default {
  opening: {
    over: ["pi-outpost", "pi-outpost"],
    title: ["Un agent IA pour vos documents techniques, sous votre contrôle", "An AI agent for your technical documents, under your control"],
    text: ["Exigences, processus, schémas, études, plannings : dans votre navigateur, sur votre machine.", "Requirements, processes, diagrams, studies, schedules: in your browser, on your machine."],
    seconds: 6.5,
  },
  closing: [
    {
      over: ["Extensions et serveurs MCP", "Extensions and MCP servers"],
      title: ["Il s'adapte à votre domaine technique", "It adapts to your technical field"],
      text: ["Vous lui ajoutez vos outils, vos données et vos règles. Par exemple un RAG, qui cherche les réponses dans vos propres documents.", "Add your own tools, data and rules. For example a RAG, which looks for answers in your own documents."],
      seconds: 9,
    },
    {
      over: ["pi-outpost · libre, licence MIT", "pi-outpost · open source, MIT license"],
      title: ["Essayez-le", "Try it"],
      text: ["laurentftech.github.io/pi-outpost", "laurentftech.github.io/pi-outpost"],
      commands: [
        ["Windows", "npm install -g @pi-outpost/native-windows-x64"],
        ["Linux", "npm install -g @pi-outpost/native-linux-x64"],
      ],
      small: ["L'interface, les commandes, les calculs et les refus de ce film sont réels. Seules les réponses du modèle sont écrites d'avance.", "The interface, the commands, the calculations and the refusals in this film are real. Only the model's replies are written in advance."],
      seconds: 10.5,
    },
  ],
};
