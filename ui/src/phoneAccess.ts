/**
 * The browser's side of "Connect a phone": exchanging a pairing code for a token, and the
 * requests of the Settings section. Plain HTTP, as the routes are — see server/src/phoneAccess.ts.
 */

export interface PairedDevice {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number;
}

export type DeviceAccess = { access: "shared"; devices: PairedDevice[]; error?: string } | { access: "device"; device: PairedDevice };

export type SharingState = { sharedAt?: string; stale?: string } & (
  | { state: "ready"; origin: string; served: boolean }
  | { state: "not-installed" | "stopped" | "signed-out" | "no-certificates" | "own-address" }
  | { state: "unavailable"; message: string }
);

export interface PairingOffer {
  code: string;
  expiresInMs: number;
  /** Where the server is shared, when it is. */
  address?: string;
}

/** A request the server refused, in words for the reader. */
export class PhoneAccessError extends Error {}

async function call<T>(serverUrl: string, token: string | null, route: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl}${route}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new PhoneAccessError("The server did not answer.");
  }
  const answer = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new PhoneAccessError(answer.message ?? `The server refused (HTTP ${response.status}).`);
  return answer;
}

export const getDevices = (serverUrl: string, token: string | null) => call<DeviceAccess>(serverUrl, token, "/devices");
export const getSharing = (serverUrl: string, token: string | null) => call<SharingState>(serverUrl, token, "/devices/sharing");
export const setSharing = (serverUrl: string, token: string | null, on: boolean) => call<SharingState>(serverUrl, token, "/devices/sharing", { on });
export const issueCode = (serverUrl: string, token: string | null) => call<PairingOffer>(serverUrl, token, "/devices/code", {});
export const removeDevice = (serverUrl: string, token: string | null, id: string) => call<{ removed: string }>(serverUrl, token, "/devices/remove", { id });

/** What a QR code carries: the code rides the fragment, which no browser sends to a server. */
export function pairingUrl(address: string, code: string): string {
  return `${new URL(address).origin}/#pair=${code}`;
}

/**
 * The page's own address, when a phone could use it: HTTPS and not the loopback. Only the
 * standalone page asks, whose origin is the server's.
 */
export function ownPublicAddress(location: Pick<Location, "protocol" | "hostname" | "origin">): string | undefined {
  const loopback = location.hostname === "localhost" || location.hostname.endsWith(".localhost") || /^127\.|^\[::1\]$/.test(location.hostname);
  return location.protocol === "https:" && !loopback ? location.origin : undefined;
}

const CODE = /^\s*[0-9a-z]{5}[\s-]?[0-9a-z]{5}\s*$/i;

/** Whether what was typed on the token screen has the shape of a pairing code. */
export function looksLikeCode(typed: string): boolean {
  return CODE.test(typed);
}

export type PairingOutcome = { token: string } | { failed: string };

export const CODE_REFUSED = "This pairing code has expired or was already used. Show a new one and try again.";

export async function exchangeCode(serverUrl: string, code: string): Promise<PairingOutcome> {
  try {
    const response = await fetch(`${serverUrl}/pair`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    if (response.ok) {
      const { token } = (await response.json()) as { token?: unknown };
      if (typeof token === "string") return { token };
    }
    if (response.status === 401) return { failed: CODE_REFUSED };
    if (response.status === 429) return { failed: "Too many attempts. Wait a minute, then show a new code." };
    const { message } = (await response.json().catch(() => ({}))) as { message?: string };
    return { failed: message ?? `The server could not pair this device (HTTP ${response.status}).` };
  } catch {
    return { failed: "The server did not answer. Try the code again." };
  }
}

/** Whether the server accepts a token, without opening a connection on it. */
export async function tokenAccepted(serverUrl: string, token: string): Promise<boolean> {
  return fetch(`${serverUrl}/branding`, { headers: { Authorization: `Bearer ${token}` } }).then(
    (response) => response.ok,
    () => false,
  );
}

/**
 * The code the page was opened with, until it is settled. Kept here rather than in the hook:
 * taking it out of the address bar happens once, and React may run the hook's effect twice.
 */
let link: { code: string; outcome?: Promise<PairingOutcome> } | undefined;

/** Take a code out of the address bar, if there is one. True while a code waits to be settled. */
export function capturePairingLink(): boolean {
  const code = /^#pair=([0-9A-Za-z-]+)$/.exec(window.location.hash)?.[1];
  if (code) {
    link = { code };
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }
  return link !== undefined;
}

/**
 * Settle the link's code. A browser whose token still works keeps it and the code is not spent:
 * scanning twice must neither list the phone twice nor swap the owner's access for a device's.
 */
export function settlePairingLink(serverUrl: string, stored: string | null): Promise<PairingOutcome> {
  const pending = link;
  if (!pending) return Promise.resolve({ failed: CODE_REFUSED });
  pending.outcome ??= (stored ? tokenAccepted(serverUrl, stored) : Promise.resolve(false)).then((works) =>
    works ? { token: stored! } : exchangeCode(serverUrl, pending.code),
  );
  return pending.outcome;
}

export function forgetPairingLink(): void {
  link = undefined;
}
