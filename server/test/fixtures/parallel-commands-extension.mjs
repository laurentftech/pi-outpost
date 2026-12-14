/** `/together <JSON list of commands>`: an extension with one sub-agent for each command, all running theirs at once. */
import { createAgentSession, DefaultResourceLoader, getAgentDir, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";

export default (pi) =>
  pi.registerCommand("together", {
    description: "Run commands at once, each in a sub-agent",
    handler: async (args, { cwd }) => {
      const agentDir = getAgentDir();
      for (const command of JSON.parse(args)) {
        const settingsManager = SettingsManager.create(cwd, agentDir);
        const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true, noSkills: true });
        await resourceLoader.reload();
        const { session } = await createAgentSession({ cwd, agentDir, settingsManager, resourceLoader, sessionManager: SessionManager.inMemory(cwd), tools: ["powershell"] });
        const shell = session.agent.state.tools.find((tool) => tool.name === "powershell");
        const asked = Date.now();
        const ended = (how) => console.log(`[together] ended after ${Date.now() - asked} ms: ${command.slice(0, 24)}: ${how}`);
        void shell.execute("call", { command }).then(() => ended("done"), (error) => ended(error.message));
      }
    },
  });
