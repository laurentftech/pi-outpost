/**
 * A command the user typed with `!`, run as the terminal panel runs its shell when `terminal.sandbox`
 * confines it: through the same runner, with the same policy (`confinedLaunch`), one launch per
 * command, the way the confinement canary runs its one command.
 *
 * A typed command is the user's own hand, as the terminal is: it gets what the terminal gets, never
 * the agent's shell nor anything looser. No timeout: the user stops it.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { BashOperations } from "@earendil-works/pi-coding-agent";
import { runConfinedProcess } from "./confinedBash.ts";
import { mxcSdk, runThroughSdk, sdkRequest } from "./mxcSdk.ts";
import { confinedLaunch, type TerminalConfinement } from "./terminalManager.ts";

/** The shell a typed command runs in under the terminal's runner: PowerShell on Windows, bash (or sh) elsewhere. */
export function typedCommandShell(platform: NodeJS.Platform = process.platform, exists: (file: string) => boolean = existsSync): string {
  if (platform === "win32") return path.win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return exists("/bin/bash") ? "/bin/bash" : "/bin/sh";
}

/** How `shell` is given one command line to run. */
export function typedCommandArgs(shell: string, command: string): string[] {
  const name = path.win32.basename(shell).toLowerCase().replace(/\.exe$/, "");
  return name === "powershell" || name === "pwsh" ? ["-NoProfile", "-NonInteractive", "-Command", command] : ["-c", command];
}

/** Operations that run each command inside the terminal's confinement. */
export function terminalCommandOperations(confine: TerminalConfinement, shell: string = typedCommandShell()): BashOperations {
  const windows = process.platform === "win32";
  return {
    exec: async (command, cwd, { onData, signal }) => {
      const launch = await confinedLaunch(confine, shell, typedCommandArgs(shell, command), cwd);
      try {
        if (launch.mxc !== undefined && process.platform !== "linux") {
          // MXC runs in process through its SDK on macOS and Windows, as the canary's command does.
          const loaded = await mxcSdk();
          if ("reason" in loaded) throw new Error(loaded.reason);
          const { exitCode } = await runThroughSdk(loaded.sdk, sdkRequest(launch.mxc), { onData, ...(signal ? { signal } : {}) });
          return { exitCode };
        }
        return await runConfinedProcess(launch.file, launch.args, { cwd: launch.cwd, env: launch.env, onData, ...(signal ? { signal } : {}), windows });
      } finally {
        await launch.files.dispose().catch(() => {});
      }
    },
  };
}
