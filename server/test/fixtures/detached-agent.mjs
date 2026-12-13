/**
 * A program an extension starts: it loads pi's SDK, makes a session as such programs do, and runs the tool
 * calls it was told to. `node detached-agent.mjs <out.json> <request as JSON>`, where a request is
 * `{ sdk, cwd, agentDir, calls: [[tool, params], …], extensionPaths?, mcp?, pause? }`. `mcp`
 * starts pi's MCP extension too, and says once it did. `pause` names a file: the
 * calls wait until it exists, once `<out.json>.ready` says the session does.
 */
import { existsSync, renameSync, writeFileSync } from "node:fs";

const [out, request] = process.argv.slice(2);
const { sdk, cwd, agentDir, calls, extensionPaths = [], mcp, pause } = JSON.parse(request);
const write = (file, value) => {
  writeFileSync(`${file}.part`, JSON.stringify(value));
  renameSync(`${file}.part`, file);
};

const { createAgentSession, createMcpExtension, DefaultResourceLoader, SessionManager, SettingsManager } = await import(sdk);
const settingsManager = SettingsManager.create(cwd, agentDir);
const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noSkills: true, additionalExtensionPaths: extensionPaths, extensionFactories: mcp ? [createMcpExtension()] : [] });
await resourceLoader.reload();
const { session } = await createAgentSession({ cwd, agentDir, settingsManager, resourceLoader, sessionManager: SessionManager.inMemory(cwd) });

if (mcp) await session.bindExtensions({});
if (pause) {
  write(`${out}.ready`, true);
  while (!existsSync(pause)) await new Promise((resolve) => setTimeout(resolve, 50));
}
const results = [];
for (const [name, params, abortAfter] of calls) {
  const tool = session.agent.state.tools.find((candidate) => candidate.name === name);
  if (!tool) {
    results.push("NO SUCH TOOL");
    continue;
  }
  const abort = new AbortController();
  const updates = [];
  try {
    const result = await tool.execute("call", params, abort.signal, (update) => {
      updates.push(update.content[0].text);
      if (abortAfter) abort.abort();
    });
    results.push([...updates, result.content.map((part) => part.text).join("")].join("|"));
  } catch (error) {
    results.push(`REFUSED ${error.message}`);
  }
}
write(out, { tools: session.getAllTools().map((tool) => tool.name).sort(), results });
// Nothing left to do: what still holds this process open is what is under test.
