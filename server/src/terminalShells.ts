import fs from "node:fs";
import path from "node:path";

export interface TerminalShell {
  id: string;
  label: string;
  shell: string;
  args: string[];
}

/** Resolve executables without running a shell or accepting commands from the client. */
export function findShellExecutable(command: string): string | undefined {
  const candidates = path.isAbsolute(command) ? [command] : (process.env.PATH ?? "").split(path.delimiter).filter(Boolean).map(dir => path.join(dir, command));
  return candidates.find(candidate => {
    try {
      if (!fs.statSync(candidate).isFile()) return false;
      fs.accessSync(candidate, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK);
      return true;
    } catch { return false; }
  });
}

/**
 * Windows' default terminal shell. Unconfined: PowerShell 7 where it is installed — it parses the
 * `&&` and `||` people and models write, and a command typed with `!` runs there too — else Windows
 * PowerShell, else cmd. Confined: Windows PowerShell, the shell the runners are checked with.
 */
export function windowsDefaultShell(options: {
  confined?: boolean;
  pwsh?: string;
  systemRoot: string;
  comspec?: string;
  exists: (file: string) => boolean;
}): { shell: string; args: string[] } {
  if (!options.confined && options.pwsh) return { shell: options.pwsh, args: ["-NoLogo"] };
  const powershell = path.win32.join(options.systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // Confined, PowerShell's progress bars fail: drawing one reads the console buffer back, which the
  // sandbox refuses ("Accès refusé 0x5 … tampon de sortie de la console"), and the command dies with
  // it (Invoke-WebRequest, Expand-Archive…). Turned off for the session. And its execution policy
  // cannot be read there (the registry is refused), so every .ps1 - npm.ps1 included - fails
  // "AuthorizationManager": given for the process, as Windows' own default.
  if (options.exists(powershell)) return { shell: powershell, args: options.confined ? CONFINED_POWERSHELL_ARGS : [] };
  return { shell: options.comspec ?? path.win32.join(options.systemRoot, "System32", "cmd.exe"), args: [] };
}

/** The default confined PowerShell's arguments (see windowsDefaultShell). */
export const CONFINED_POWERSHELL_ARGS = ["-ExecutionPolicy", "RemoteSigned", "-NoExit", "-Command", "$ProgressPreference='SilentlyContinue'"];

export function installedTerminalShells(options: {
  platform?: NodeJS.Platform;
  confined?: boolean;
  gitBash?: string;
  defaultShell: { shell: string; args: string[] };
  configured?: boolean;
  resolve?: (command: string) => string | undefined;
}): TerminalShell[] {
  const platform = options.platform ?? process.platform;
  const resolve = options.resolve ?? findShellExecutable;
  const shells: TerminalShell[] = [];
  const add = (id: string, label: string, shell: string, args: string[] = []) => {
    const executable = resolve(shell);
    const key = (value: string) => platform === "win32" ? value.toLowerCase() : value;
    if (executable && !shells.some(item => key(item.shell) === key(executable))) shells.push({ id, label, shell: executable, args });
  };
  if (options.configured) add("configured", "Configured shell", options.defaultShell.shell, options.defaultShell.args);
  if (platform === "win32") {
    add("powershell", "Windows PowerShell", path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), options.confined ? ["-ExecutionPolicy", "RemoteSigned", "-NoExit", "-Command", "$ProgressPreference='SilentlyContinue'"] : []);
    // Its startup update notification can crash while ConPTY is still sizing the console.
    add("pwsh", "PowerShell 7", "pwsh.exe", options.confined ? ["-NoLogo", "-ExecutionPolicy", "RemoteSigned", "-NoExit", "-Command", "$ProgressPreference='SilentlyContinue'"] : ["-NoLogo"]);
    add("cmd", "Command Prompt", process.env.COMSPEC ?? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"));
    if (!options.confined && options.gitBash) add("git-bash", "Git Bash", options.gitBash, ["-l"]);
  } else {
    add("default", path.basename(options.defaultShell.shell), options.defaultShell.shell, options.defaultShell.args);
    for (const shell of ["bash", "zsh", "fish", "sh"]) add(shell, shell, shell, shell === "sh" ? ["-l"] : options.confined && platform === "darwin" ? ["-i"] : ["-l"]);
  }
  return shells;
}
