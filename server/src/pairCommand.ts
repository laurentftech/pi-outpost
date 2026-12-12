/** `pi-outpost pair`: a pairing code from the running server, as a QR code in the terminal. */
import qrcode from "qrcode-generator";

/**
 * The address a QR code carries. The code rides the fragment, which no browser sends to a server:
 * it stays out of every log on the way.
 */
export function pairingUrl(address: string, code: string): string {
  return `${new URL(address).origin}/#pair=${code}`;
}

/**
 * A QR code in half-blocks, two modules to a character, black on white whatever the terminal's
 * colours: a scanner wants dark on light, and the quiet border with it.
 */
export function terminalQr(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const dark = (row: number, column: number) => row >= 0 && column >= 0 && row < size && column < size && qr.isDark(row, column);
  const lines: string[] = [];
  for (let row = -2; row < size + 2; row += 2) {
    let line = "";
    for (let column = -2; column < size + 2; column++) {
      const top = dark(row, column);
      const bottom = dark(row + 1, column);
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
    }
    lines.push(`\u001b[30;107m${line}\u001b[0m`);
  }
  return lines.join("\n");
}

export async function runPair(input: { url: string; token: string; out: (text: string) => void; err: (text: string) => void }): Promise<number> {
  let response: Response;
  try {
    response = await fetch(new URL("/devices/code", input.url), { method: "POST", headers: { Authorization: `Bearer ${input.token}` }, signal: AbortSignal.timeout(30_000) });
  } catch {
    input.err(`No pi-outpost server answers at ${input.url}\nStart it first, or name its configuration with --config, --profile or --port.\n`);
    return 1;
  }
  const answer = (await response.json().catch(() => ({}))) as { code?: string; address?: string; expiresInMs?: number; message?: string };
  if (!response.ok || !answer.code) {
    input.err(
      response.status === 401
        ? `The server at ${input.url} does not accept this configuration's access token: it was started with another one.\n`
        : `The server at ${input.url} gave no pairing code${answer.message ? `: ${answer.message}` : ` (HTTP ${response.status}). It may be an older version.`}\n`,
    );
    return 1;
  }
  if (!answer.address) {
    input.err("This server has no address a phone can reach yet.\nOpen its interface, then Settings > Connect a phone, to share it on your Tailscale network.\n");
    return 1;
  }
  input.out(
    `${terminalQr(pairingUrl(answer.address, answer.code))}\n\n` +
      `Scan it with the phone's camera, or open ${answer.address} there and type ${answer.code}\n` +
      `Works once, for ${Math.round((answer.expiresInMs ?? 0) / 60_000)} minutes. The phone needs Tailscale, signed in to the same network.\n`,
  );
  return 0;
}
