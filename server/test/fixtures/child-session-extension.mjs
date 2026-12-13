/**
 * An extension that starts a session of its own, as sub-agent extensions do, and writes down what
 * that child's tools are and what its `read` of the file named in CHILD_SESSION_READS answered.
 */
import { writeFileSync } from "node:fs";
import { createAgentSession, DefaultResourceLoader, getAgentDir, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";

export default (pi) => {
  pi.on("session_start", async (_event, ctx) => {
    const agentDir = getAgentDir();
    const settingsManager = SettingsManager.create(ctx.cwd, agentDir);
    const resourceLoader = new DefaultResourceLoader({ cwd: ctx.cwd, agentDir, settingsManager, noExtensions: process.env.CHILD_SESSION_DISCOVERS !== "1" });
    await resourceLoader.reload();
    const { session } = await createAgentSession({ cwd: ctx.cwd, agentDir, settingsManager, resourceLoader, sessionManager: SessionManager.inMemory(ctx.cwd) });
    const read = session.agent.state.tools.find((tool) => tool.name === "read");
    const answer = await read.execute("call", { path: process.env.CHILD_SESSION_READS }).then(
      (result) => result.content[0].text,
      (error) => `REFUSED ${error.message}`,
    );
    writeFileSync(
      process.env.CHILD_SESSION_REPORT,
      JSON.stringify({ answer, tools: session.getAllTools().map((tool) => `${tool.sourceInfo.source}:${tool.name}`) }),
    );
    session.dispose();
  });
};
