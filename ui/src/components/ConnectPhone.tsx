import qrcode from "qrcode-generator";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { forgetToken } from "../authToken";
import {
  getDevices,
  getSharing,
  issueCode,
  ownPublicAddress,
  pairingUrl,
  removeDevice,
  setSharing,
  type DeviceAccess,
  type PairedDevice,
  type SharingState,
} from "../phoneAccess";

const POLL_MS = 2_000;
const BUTTON =
  "rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-700 hover:border-zinc-500 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500";
const PRIMARY =
  "rounded-md border border-emerald-300 px-2 py-1.5 text-sm text-emerald-700 hover:border-emerald-500 disabled:opacity-50 dark:border-emerald-900 dark:text-emerald-400 dark:hover:border-emerald-600";
const NOTE = "text-xs text-zinc-600 dark:text-zinc-400";

/** Black on white in either theme, with its quiet border: what a camera expects. */
export function QrCode({ text }: { text: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) for (let column = 0; column < size; column++) if (qr.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
  return (
    <svg role="img" aria-label="Pairing QR code" viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" className="mx-auto block w-56 max-w-full rounded-md">
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

const say = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const day = (time: number): string => new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const outside = (href: string, text: string) => (
  <a href={href} target="_blank" rel="noreferrer" className="underline">
    {text}
  </a>
);

/** What to do next, for each thing that stands between the server and the tailnet. */
function missingStep(sharing: SharingState): ReactNode {
  switch (sharing.state) {
    case "not-installed":
      return <>A phone needs a private way to reach this computer. Install {outside("https://tailscale.com/download", "Tailscale")} here and on the phone, signed in to the same account.</>;
    case "stopped":
      return "Tailscale is installed but not running. Start it on this computer.";
    case "signed-out":
      return "Tailscale is running but signed out. Sign in on this computer.";
    case "no-certificates":
      return <>Your Tailscale network does not have HTTPS yet. Turn on MagicDNS and HTTPS Certificates on its {outside("https://login.tailscale.com/admin/dns", "DNS page")}.</>;
    case "own-address":
      return "This server has its own address. Open this page at its HTTPS address to show a code for it.";
    case "unavailable":
      return <span className="whitespace-pre-wrap break-words">{sharing.message}</span>;
    case "ready":
      return null;
  }
}

/**
 * Settings > Connect a phone. With the shared token: sharing on the tailnet, a code to scan, and
 * the paired devices. On a paired device: leaving, and nothing else.
 */
export function ConnectPhone({ serverUrl, token, location = window.location }: { serverUrl: string; token: string | null; location?: Parameters<typeof ownPublicAddress>[0] }) {
  const [open, setOpen] = useState(false);
  const [access, setAccess] = useState<DeviceAccess | null>(null);
  const [sharing, setSharingState] = useState<SharingState | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [offer, setOffer] = useState<{ code: string; url: string; address: string; until: number; known: string[] } | null>(null);
  const [left, setLeft] = useState(0);
  const [joined, setJoined] = useState<PairedDevice | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const acting = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const own = ownPublicAddress(location);

  /** One request at a time, its failure shown, nothing said to a panel that has gone. */
  const act = useCallback(async (work: () => Promise<void>) => {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      if (mounted.current) setError(say(failure));
    } finally {
      acting.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  const load = useCallback(async () => {
    const devices = await getDevices(serverUrl, token);
    if (!mounted.current) return;
    setAccess(devices);
    if (devices.access === "shared") {
      const state = await getSharing(serverUrl, token);
      if (mounted.current) setSharingState(state);
    }
  }, [serverUrl, token]);

  // The countdown, and whether someone has joined meanwhile.
  useEffect(() => {
    if (!offer) return;
    const tick = () => {
      const remaining = offer.until - Date.now();
      setLeft(Math.max(0, Math.ceil(remaining / 1000)));
      if (remaining <= 0) {
        setOffer(null);
        setExpired(true);
      }
    };
    tick();
    let current = true;
    const clock = window.setInterval(tick, 1_000);
    const poll = window.setInterval(() => {
      getDevices(serverUrl, token).then(
        (devices) => {
          if (!current || devices.access !== "shared") return;
          setAccess(devices);
          const arrived = devices.devices.find((device) => !offer.known.includes(device.id));
          if (!arrived) return;
          setOffer(null);
          setJoined(arrived);
        },
        // A poll lost to a hiccup is made up by the next one.
        () => {},
      );
    }, POLL_MS);
    return () => {
      current = false;
      window.clearInterval(clock);
      window.clearInterval(poll);
    };
  }, [offer, serverUrl, token]);

  const showCode = () =>
    act(async () => {
      const known = await getDevices(serverUrl, token);
      const { code, expiresInMs, address } = await issueCode(serverUrl, token);
      if (!mounted.current) return;
      const at = own ?? address;
      if (!at) {
        // Sharing was undone outside this panel since it was read.
        setSharingState(await getSharing(serverUrl, token));
        return;
      }
      setJoined(null);
      setExpired(false);
      setLeft(Math.ceil(expiresInMs / 1000));
      setOffer({ code, address: at, url: pairingUrl(at, code), until: Date.now() + expiresInMs, known: known.access === "shared" ? known.devices.map((device) => device.id) : [] });
    });

  const share = (on: boolean) =>
    act(async () => {
      const state = await setSharing(serverUrl, token, on);
      if (!mounted.current) return;
      setSharingState(state);
      setConfirming(false);
      if (!on) setOffer(null);
    });

  const remove = (id: string) =>
    act(async () => {
      await removeDevice(serverUrl, token, id);
      if (!mounted.current) return;
      if (joined?.id === id) setJoined(null);
      setAccess(await getDevices(serverUrl, token));
    });

  const leave = (id: string) =>
    act(async () => {
      // The server closes the connection, which brings the token screen up.
      await removeDevice(serverUrl, token, id);
      forgetToken();
    });

  const reachable = own ?? sharing?.sharedAt;

  return (
    <section className="mb-4 border-b border-zinc-200 pb-4 dark:border-zinc-800" data-testid="connect-phone">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            setOpen(false);
            setOffer(null);
            setConfirming(false);
            return;
          }
          setOpen(true);
          setJoined(null);
          setExpired(false);
          void act(load);
        }}
        className="flex w-full items-center justify-between text-left text-sm text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
      >
        <span>Connect a phone</span>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          {error && (
            <p role="alert" className="whitespace-pre-wrap break-words text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          {!access && !error && <p className={NOTE}>Checking…</p>}

          {access?.access === "device" && (
            <>
              <p className={NOTE}>This device is connected as “{access.device.name}”, since {day(access.device.createdAt)}.</p>
              <button type="button" disabled={busy} onClick={() => void leave(access.device.id)} className={BUTTON}>
                Disconnect this device
              </button>
            </>
          )}

          {access?.access === "shared" && access.error && <p className={`${NOTE} break-words`}>Devices cannot be paired: {access.error}</p>}

          {access?.access === "shared" && !access.error && (
            <>
              {offer ? (
                <div className="space-y-2 text-center">
                  <QrCode text={offer.url} />
                  <p className={NOTE}>
                    Scan with the phone’s camera, or open <span className="font-mono [overflow-wrap:anywhere]">{offer.address}</span> there and type
                  </p>
                  <p className="font-mono text-lg tracking-wider text-zinc-900 dark:text-zinc-100" data-testid="pairing-code">
                    {offer.code}
                  </p>
                  <p className={NOTE}>
                    Works once, for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                  </p>
                </div>
              ) : reachable ? (
                <>
                  {joined && (
                    <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
                      {joined.name} is connected.
                    </p>
                  )}
                  {expired && <p className={NOTE}>The code has expired.</p>}
                  <button type="button" disabled={busy} onClick={() => void showCode()} className={`${PRIMARY} w-full`}>
                    {joined ? "Connect another device" : expired ? "Show a new code" : "Show a QR code"}
                  </button>
                </>
              ) : sharing?.state === "ready" ? (
                confirming ? (
                  <div className="space-y-2">
                    <p className={NOTE}>
                      pi-outpost will be served at <span className="font-mono [overflow-wrap:anywhere]">{sharing.stale ?? sharing.origin}</span>, for the devices of your Tailscale network only. A certificate is requested for this address, so the computer’s name appears in public certificate logs.
                    </p>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void share(true)} className={PRIMARY}>
                        {busy ? "Sharing…" : "Share"}
                      </button>
                      <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={BUTTON}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className={NOTE}>
                      {sharing.stale
                        ? `${sharing.stale} no longer reaches this server: it has changed port.`
                        : "Tailscale is ready. Share pi-outpost on your private network, then scan a code with the phone."}
                    </p>
                    <button type="button" disabled={busy} onClick={() => setConfirming(true)} className={`${PRIMARY} w-full`}>
                      {sharing.stale ? "Repair…" : "Share with Tailscale…"}
                    </button>
                  </div>
                )
              ) : (
                sharing && (
                  <div className="space-y-2">
                    <p className={NOTE}>{missingStep(sharing)}</p>
                    <button type="button" disabled={busy} onClick={() => void act(load)} className={BUTTON}>
                      Check again
                    </button>
                  </div>
                )
              )}

              {access.devices.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">Connected devices</h4>
                  <ul className="space-y-1">
                    {access.devices.map((device) => (
                      <li key={device.id} className="flex items-center justify-between gap-2 rounded bg-zinc-50 px-2 py-1 text-xs dark:bg-zinc-800">
                        <span className="min-w-0 text-zinc-700 dark:text-zinc-300">
                          {device.name}
                          <span className="block text-zinc-500 dark:text-zinc-400">
                            Added {day(device.createdAt)}, last used {day(device.lastUsedAt)}
                          </span>
                        </span>
                        <button type="button" disabled={busy} onClick={() => void remove(device.id)} aria-label={`Remove ${device.name}`} className={BUTTON}>
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {sharing?.sharedAt && (
                <p className={NOTE}>
                  Shared at <span className="font-mono [overflow-wrap:anywhere]">{sharing.sharedAt}</span>.{" "}
                  <button type="button" disabled={busy} onClick={() => void share(false)} className="underline disabled:opacity-50">
                    Stop sharing
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
