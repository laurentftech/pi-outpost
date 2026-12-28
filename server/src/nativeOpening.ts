/**
 * When opening a file from the tree may start a program of the machine the server runs on.
 *
 * A binary file has nothing to show in the viewer, so it opens in its associated application. That
 * application starts outside the sandbox, on the server's screen: never for a file that is itself a
 * program, since the agent may have written it, and never for someone sitting elsewhere.
 */
import { open } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import { isLoopbackHost } from "./config.ts";

/**
 * What opening runs rather than shows, on any system: programs, installers, scripts (a UTF-16 one
 * reads as binary), and files whose only use is to launch or configure something.
 */
const RUNNABLE = new Set(
  (
    "exe com scr pif cpl msi msp mst msix msixbundle appx appxbundle appinstaller application gadget dll ocx sys drv " +
    "bat cmd ps1 psm1 psd1 ps1xml psc1 vb vbs vbe js jse mjs cjs ws wsf wsh wsc sct hta reg inf ins isp job msc msh " +
    "lnk url scf website library-ms search-ms settingcontent-ms theme themepack diagcab chm hlp xll wll " +
    "iso img vhd vhdx rdp jar jnlp py pyw pyc pyz rb pl php sh bash zsh fish csh ksh " +
    "app command tool action workflow scpt scptd applescript osax pkg mpkg dmg terminal inetloc fileloc webloc prefpane kext " +
    "desktop appimage run bin elf so dylib deb rpm snap flatpak flatpakref"
  ).split(" "),
);

/** The first bytes of a program, whatever the file is called: Windows, Linux, macOS (thin and fat), and `#!`. */
const PROGRAM_SIGNATURES = ["4d5a", "7f454c46", "feedface", "feedfacf", "cefaedfe", "cffaedfe", "cafebabe", "2321"].map((hex) => Buffer.from(hex, "hex"));

/** Whether opening this file would run it. A name without an extension says nothing: refused too. */
export function opensAsAProgram(file: string, head: Buffer): boolean {
  // Windows drops trailing dots and spaces: `tool.exe.` is `tool.exe`. A colon names a hidden stream.
  const name = path.basename(file).replace(/[. ]+$/, "").toLowerCase();
  const extension = path.extname(name).slice(1);
  if (extension === "" || name.includes(":") || RUNNABLE.has(extension)) return true;
  return PROGRAM_SIGNATURES.some((signature) => head.subarray(0, signature.length).equals(signature));
}

/** A file's first bytes, enough to tell a binary from a text. */
export async function readHead(file: string, bytes = 8192): Promise<Buffer> {
  const handle = await open(file, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Whether the browser of this request runs on the server's own machine. Tailscale and a reverse
 * proxy reach the server from the loopback too: they give themselves away by the address the
 * browser asked for, or by the headers they add. Behind SSH, the screen is not the user's.
 */
export function onServersOwnScreen(request: Pick<IncomingMessage, "headers" | "socket">, env: NodeJS.ProcessEnv = process.env): boolean {
  const from = (request.socket.remoteAddress ?? "").replace(/^::ffff:/i, "");
  if (!isLoopbackHost(from)) return false;
  if (Object.keys(request.headers).some((name) => name === "forwarded" || name === "via" || /^(x-forwarded-|x-real-ip|tailscale-|cf-)/.test(name))) return false;
  if (env.SSH_CONNECTION || env.SSH_CLIENT) return false;
  try {
    return isLoopbackHost(new URL(`http://${request.headers.host ?? ""}`).hostname.replace(/^\[|\]$/g, ""));
  } catch {
    return false;
  }
}
