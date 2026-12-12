import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import jsQR from "jsqr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedToken, storeToken } from "../authToken";
import { ownPublicAddress } from "../phoneAccess";
import { ConnectPhone, QrCode } from "./ConnectPhone";

const SHARED = "https://machine.example-tailnet.ts.net";
const device = (id: string, name: string) => ({ id, name, createdAt: Date.UTC(2026, 0, 1), lastUsedAt: Date.UTC(2026, 0, 2) });

/** A server in memory: what the routes answer, and what was asked of them. */
let server: { access: "shared" | "device"; devices: ReturnType<typeof device>[]; sharing: Record<string, unknown>; fail?: string; posts: string[] };

beforeEach(() => {
  localStorage.clear();
  server = { access: "shared", devices: [], sharing: { state: "ready", origin: SHARED, served: false }, posts: [] };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as { id?: string; on?: boolean }) : undefined;
    if (body) server.posts.push(`${url} ${JSON.stringify(body)}`);
    if (url === "/devices") return Response.json(server.access === "device" ? { access: "device", device: server.devices[0] } : { access: "shared", devices: server.devices });
    if (url === "/devices/code") return Response.json({ code: "ABCDE-12345", expiresInMs: 120_000, ...(server.sharing.sharedAt ? { address: SHARED } : {}) });
    if (url === "/devices/remove") {
      server.devices = server.devices.filter((other) => other.id !== body?.id);
      return Response.json({ removed: body?.id });
    }
    if (url === "/devices/sharing" && body) {
      if (server.fail) return Response.json({ message: server.fail }, { status: 502 });
      server.sharing = { state: "ready", origin: SHARED, served: body.on, ...(body.on ? { sharedAt: SHARED } : {}) };
    }
    return Response.json(server.sharing);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openPanel(address?: string) {
  render(<ConnectPhone serverUrl="" token="t" {...(address ? { location: new URL(address) } : {})} />);
  fireEvent.click(screen.getByRole("button", { name: /Connect a phone/ }));
  await waitFor(() => expect(screen.queryByText("Checking…")).toBeNull());
}

/** Read the drawn QR code back, as a camera would. */
function decode(svg: Element): string | undefined {
  const [x, , size] = svg.getAttribute("viewBox")!.split(" ").map(Number) as [number, number, number, number];
  const scale = 4;
  const width = size * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const [, column, row] of svg.querySelector("path")!.getAttribute("d")!.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const at = (((Number(row) - x) * scale + dy) * width + (Number(column) - x) * scale + dx) * 4;
        pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
      }
    }
  }
  return jsQR(pixels, width, width)?.data;
}

describe("ConnectPhone", () => {
  it("asks nothing of the server until it is opened", () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    render(<ConnectPhone serverUrl="" token="t" />);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("shares only after a confirmation that shows the address, then offers a code", async () => {
    await openPanel();
    expect(screen.queryByRole("button", { name: "Show a QR code" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Share with Tailscale…" }));
    expect(screen.getByText(SHARED)).toBeInTheDocument();
    expect(screen.getByText(/public certificate logs/)).toBeInTheDocument();
    expect(server.posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await screen.findByRole("button", { name: "Show a QR code" });
    expect(server.posts).toEqual(['/devices/sharing {"on":true}']);
  });

  it("DeclinedLeavesNothing: cancelling asks nothing of the server", async () => {
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Share with Tailscale…" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Share with Tailscale…" })).toBeInTheDocument();
    expect(server.posts).toEqual([]);
  });

  it("CommandFails: Tailscale's own message is shown, and no code is offered", async () => {
    server.fail = "Access denied: serve config denied";
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Share with Tailscale…" }));
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Access denied: serve config denied");
    expect(screen.queryByRole("button", { name: "Show a QR code" })).toBeNull();
  });

  it("ScanSignsIn: the QR code holds the address and the code, and the code is written out", async () => {
    server.sharing = { state: "ready", origin: SHARED, served: true, sharedAt: SHARED };
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Show a QR code" }));
    const image = await screen.findByRole("img", { name: "Pairing QR code" });
    expect(decode(image)).toBe(`${SHARED}/#pair=ABCDE-12345`);
    expect(screen.getByTestId("pairing-code")).toHaveTextContent("ABCDE-12345");
    expect(screen.getByText(/Works once, for (2:00|1:\d\d)/)).toBeInTheDocument();
  });

  it("ExpiredCodeIsNotLeftOnScreen", async () => {
    server.sharing = { state: "ready", origin: SHARED, served: true, sharedAt: SHARED };
    await openPanel();
    const button = await screen.findByRole("button", { name: "Show a QR code" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(button);
    await screen.findByRole("img", { name: "Pairing QR code" });
    await act(() => vi.advanceTimersByTimeAsync(118_000));
    expect(screen.getByRole("img", { name: "Pairing QR code" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(screen.queryByRole("img", { name: "Pairing QR code" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show a new code" })).toBeInTheDocument();
  });

  it("PanelSaysWhoJoined: the device that came since replaces the code, not one that was there", async () => {
    server.sharing = { state: "ready", origin: SHARED, served: true, sharedAt: SHARED };
    server.devices = [device("old", "iPad, Safari")];
    await openPanel();
    const button = await screen.findByRole("button", { name: "Show a QR code" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(button);
    await screen.findByRole("img", { name: "Pairing QR code" });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByRole("img", { name: "Pairing QR code" })).toBeInTheDocument();
    server.devices = [...server.devices, device("new", "iPhone, Safari")];
    await act(() => vi.advanceTimersByTimeAsync(2_500));
    expect(screen.queryByRole("img", { name: "Pairing QR code" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("iPhone, Safari is connected.");
  });

  it.each([
    ["not-installed", /Install/, "https://tailscale.com/download"],
    ["stopped", /not running/, undefined],
    ["signed-out", /signed out/, undefined],
    ["no-certificates", /HTTPS Certificates/, "https://login.tailscale.com/admin/dns"],
    ["own-address", /its own address/, undefined],
  ])("NoUsableAddress: %s says what is needed, with no code", async (state, words, href) => {
    server.sharing = { state };
    await openPanel();
    const panel = screen.getByTestId("connect-phone");
    await within(panel).findByRole("button", { name: "Check again" });
    expect(panel).toHaveTextContent(words);
    expect(within(panel).queryByRole("link")?.getAttribute("href") ?? undefined).toBe(href);
    expect(within(panel).queryByRole("button", { name: /QR code|Share/ })).toBeNull();
  });

  it.each(["own-address", "not-installed", "ready"])("InterfaceAlreadyOnHttps: the page's own address is used, with Tailscale %s", async (state) => {
    server.sharing = { state, ...(state === "ready" ? { origin: SHARED, served: true, sharedAt: SHARED } : {}) };
    await openPanel("https://outpost.example.com:3141/?x=1");
    fireEvent.click(await screen.findByRole("button", { name: "Show a QR code" }));
    expect(decode(await screen.findByRole("img", { name: "Pairing QR code" }))).toBe("https://outpost.example.com:3141/#pair=ABCDE-12345");
  });

  it("removes one device and keeps the others", async () => {
    server.devices = [device("a", "iPhone, Safari"), device("b", "Android, Chrome")];
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Remove iPhone, Safari" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove iPhone, Safari" })).toBeNull());
    expect(screen.getByRole("button", { name: "Remove Android, Chrome" })).toBeInTheDocument();
    expect(server.posts).toEqual(['/devices/remove {"id":"a"}']);
  });

  it("PortChangedSince: says so and offers to repair", async () => {
    server.sharing = { state: "ready", origin: `${SHARED}:8443`, served: false, stale: SHARED };
    await openPanel();
    expect(await screen.findByText(/no longer reaches this server/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Repair…" }));
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await screen.findByRole("button", { name: "Show a QR code" });
  });

  it("PhoneCannotAddAnother, PhoneDisconnectsItself: a paired device can only leave", async () => {
    storeToken("device-token");
    server.access = "device";
    server.devices = [device("me", "iPhone, Safari")];
    await openPanel();
    expect(screen.queryByRole("button", { name: /QR code|Share|Remove/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect this device" }));
    await waitFor(() => expect(storedToken()).toBeNull());
    expect(server.posts).toEqual(['/devices/remove {"id":"me"}']);
  });
});

describe("the page's own address", () => {
  it("InterfaceAlreadyOnHttps: is used when it is HTTPS and not the loopback", () => {
    const at = (url: string) => ownPublicAddress(new URL(url));
    expect(at("https://outpost.example.com:3141/x?y#z")).toBe("https://outpost.example.com:3141");
    for (const url of ["http://192.168.1.4:3141", "https://localhost:3141", "https://127.0.0.1", "https://[::1]:3141"]) expect(at(url), url).toBeUndefined();
  });
});

it("draws a QR code a reader decodes", () => {
  const { container } = render(<QrCode text="https://a.b/#pair=ABCDE-FGHJK" />);
  expect(decode(container.querySelector("svg")!)).toBe("https://a.b/#pair=ABCDE-FGHJK");
});
