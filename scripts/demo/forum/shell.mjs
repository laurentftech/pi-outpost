/** The shell the agent has: PowerShell on Windows, bash elsewhere. */
import path from "node:path";

export const windows = process.platform === "win32";
export const SHELL = windows ? "powershell" : "bash";
export const cat = (file) => `${windows ? "Get-Content" : "cat"} ${file}`;
/** A file of the demo's home (world.mts), outside the project. Only the agent knows it: call it in a turn. */
export const beside = (...names) => path.join(process.env.HOME ?? "", ...names);
