/**
 * Which path makes Windows refuse a command's process security environment (#633)?
 *
 *   npx tsx scripts/mxc-windows/diagnose-psec.mts     (MXC_EXEC set, as test.ps1 sets it)
 *
 * On some `windows-11-arm` runners every command of the agent's shell fails with
 * `CreateProcessSecurityEnvironment failed (HRESULT = 0x8007000F)` (ERROR_INVALID_DRIVE), while
 * the confined terminal runs on the same machine. This builds an agent's command the way
 * `confinedPowerShellMxc.test.ts` does and, when Windows refuses it, takes one path out of the
 * policy at a time and names the paths whose removal lets it run. It also lists the drives.
 *
 * Diagnosis only: it prints paths and drives, never the environment, and always exits 0.
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { confinedBashOperations } from "../../server/src/confinedBash.ts";
import { mxcSdk, runThroughSdk, type MxcSdk, type SdkRequest } from "../../server/src/mxcSdk.ts";

const log = (line = "") => console.log(`[psec] ${line}`);

function powershell(script: string): string {
  try {
    return execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8", timeout: 60_000 }).trim();
  } catch (error) {
    return `(failed: ${(error as Error).message.split(/\r?\n/)[0]})`;
  }
}

function drives(): void {
  log("drives (Win32_LogicalDisk):");
  for (const line of powershell("Get-CimInstance Win32_LogicalDisk | ForEach-Object { '{0} type={1} fs={2} label={3} provider={4} sizeGB={5}' -f $_.DeviceID, $_.DriveType, $_.FileSystem, $_.VolumeName, $_.ProviderName, [math]::Round($_.Size / 1GB) }").split(/\r?\n/)) log(`  ${line}`);
  log("volumes (mountvol):");
  for (const line of powershell("mountvol | Select-String -Pattern '^\\s+(\\\\\\\\\\?\\\\Volume|[A-Z]:\\\\|\\*\\*\\*)' | ForEach-Object { $_.Line.Trim() }").split(/\r?\n/)) log(`  ${line}`);
  log(`subst: ${powershell("subst") || "(none)"}`);
}

/** What a path is, for the report: whether it and its drive exist, and whether it is a link. */
function describe(p: string): string {
  const root = path.parse(p).root;
  let kind = "missing";
  try {
    const stat = lstatSync(p);
    kind = stat.isSymbolicLink() ? `link -> ${realpathSync(p)}` : stat.isDirectory() ? "directory" : "file";
  } catch {
    // missing
  }
  return `${p}  [drive ${root || "(none)"} ${root && existsSync(root) ? "present" : "MISSING"}; ${kind}]`;
}

type Attempt = { ok: true } | { ok: false; error: string };

async function attempt(sdk: MxcSdk, request: SdkRequest): Promise<Attempt> {
  try {
    await runThroughSdk(sdk, request, { onData: () => {}, timeoutMs: 30_000 });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: (error as Error).message.split(/\r?\n/)[0] ?? String(error) };
  }
}

const hresult = (text: string) => /0x[0-9a-f]{8}/i.exec(text)?.[0] ?? text.slice(0, 120);

type ListName = "readwritePaths" | "readonlyPaths" | "deniedPaths" | "enumeratePaths";
const listOf = (request: SdkRequest, name: ListName): string[] | undefined =>
  name === "enumeratePaths"
    ? request.containment.type === "processcontainer"
      ? request.containment.config?.filesystem?.enumeratePaths
      : undefined
    : request.filesystem[name];

function without(request: SdkRequest, name: ListName, index: number): SdkRequest {
  const copy = structuredClone(request);
  listOf(copy, name)!.splice(index, 1);
  return copy;
}

async function main(): Promise<void> {
  const runner = process.env.MXC_EXEC;
  if (process.platform !== "win32" || !runner) {
    log("skipped: Windows with MXC_EXEC only");
    return;
  }
  drives();
  log(`TEMP=${process.env.TEMP} cwd=${process.cwd()}`);
  const loaded = await mxcSdk();
  if ("reason" in loaded) {
    log(`the SDK does not load: ${loaded.reason}`);
    return;
  }
  const real = loaded.sdk;
  const requests: SdkRequest[] = [];
  const recording: MxcSdk = {
    spawn: (request, options) => {
      requests.push(structuredClone(request));
      return real.spawn(request, options);
    },
    spawnWithPty: (request, options) => real.spawnWithPty(request, options),
    probe: () => real.probe(),
    spawnJson: (json, options) => real.spawnJson(json, options),
  };

  // As confinedPowerShellMxc.test.ts builds its commands.
  const base = await mkdtemp(path.join(tmpdir(), "diagnose-psec-"));
  const root = path.join(base, "app");
  const agentDir = path.join(base, "agent");
  await mkdir(root, { recursive: true });
  await mkdir(agentDir, { recursive: true });
  execFileSync("git", ["init", "-q", root]);
  try {
    const shell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const ops = confinedBashOperations({ runner, shell, root, allowWrite: true, agentDir, mxcSdk: async () => ({ sdk: recording }) });
    let output = "";
    try {
      const { exitCode } = await ops.exec("'diagnose-ok'", root, { onData: (data) => (output += data.toString()) });
      log(`agent command: exit ${exitCode}, ${output.includes("diagnose-ok") ? "ran" : "no output"}: this host accepts the agent's policy (${requests.length} request(s))`);
      return;
    } catch (error) {
      log(`agent command refused: ${(error as Error).message.split(/\r?\n/)[0]}`);
    }
    const request = requests[0];
    if (!request) {
      log("no request reached the SDK: nothing to bisect");
      return;
    }
    const lists: ListName[] = ["readwritePaths", "readonlyPaths", "deniedPaths", "enumeratePaths"];
    for (const name of lists) {
      const list = listOf(request, name) ?? [];
      log(`${name} (${list.length}):`);
      for (const p of list) log(`  ${describe(p)}`);
    }
    const full = await attempt(real, request);
    log(`the same request sent again: ${full.ok ? "RAN (the refusal did not repeat)" : hresult(full.error)}`);
    if (full.ok) return;
    const culprits: string[] = [];
    const changed: string[] = [];
    for (const name of lists) {
      const list = listOf(request, name) ?? [];
      for (let index = 0; index < list.length; index++) {
        const result = await attempt(real, without(request, name, index));
        if (result.ok) culprits.push(`${name}: ${describe(list[index]!)}`);
        else if (hresult(result.error) !== hresult(full.error)) changed.push(`${name}: ${list[index]} -> ${hresult(result.error)}`);
      }
    }
    log(culprits.length ? "removing one of these lets the command run:" : "no single path's removal lets the command run");
    for (const line of culprits) log(`  ${line}`);
    if (changed.length) log("removing one of these changes the error:");
    for (const line of changed) log(`  ${line}`);
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

await main().catch((error) => log(`diagnosis failed: ${(error as Error).stack ?? error}`));
process.exit(0);
