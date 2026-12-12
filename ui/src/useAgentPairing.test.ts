import { StrictMode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedToken, storeToken } from "./authToken";
import { CODE_REFUSED, forgetPairingLink } from "./phoneAccess";
import { useAgent } from "./useAgent";

/** The sockets the hook opened, in order. */
let sockets: { url: string; onopen?: () => void; onclose?: (event: CloseEvent) => void }[];
/** The codes presented to POST /pair. */
let presented: string[];
let valid: { codes: string[]; tokens: string[] };

beforeEach(() => {
  localStorage.clear();
  forgetPairingLink();
  history.replaceState(null, "", "/");
  sockets = [];
  presented = [];
  valid = { codes: ["ABCDE-12345"], tokens: ["shared"] };
  vi.stubGlobal(
    "WebSocket",
    class {
      static OPEN = 1;
      url: string;
      readyState = 1;
      constructor(url: string) {
        this.url = url;
        sockets.push(this);
      }
      send() {}
      close() {}
    },
  );
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/pair")) {
      const { code } = JSON.parse(String(init?.body)) as { code: string };
      presented.push(code);
      if (!valid.codes.includes(code)) return new Response("{}", { status: 401 });
      valid.codes = [];
      valid.tokens.push("device-token");
      return Response.json({ token: "device-token", device: {} });
    }
    const token = (init?.headers as Record<string, string> | undefined)?.Authorization?.slice("Bearer ".length);
    return token && valid.tokens.includes(token) ? Response.json({}) : new Response("{}", { status: 401 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const tokenOf = (url: string | undefined) => url && new URL(url).searchParams.get("token");
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

describe("pairing from a link", () => {
  it("PairingLinkOpened: the code leaves the address bar, is exchanged once, and the app connects", async () => {
    history.replaceState(null, "", "/?view=x#pair=ABCDE-12345");
    // StrictMode runs effects twice, as `npm run dev` does: a code spent twice is a code refused.
    renderHook(() => useAgent(), { wrapper: StrictMode });
    expect(location.hash).toBe("");
    expect(location.search).toBe("?view=x");
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("device-token"));
    expect(presented).toEqual(["ABCDE-12345"]);
    expect(storedToken()).toBe("device-token");
    expect(sockets.every((socket) => tokenOf(socket.url) === "device-token"), "no connection before the code is settled").toBe(true);
  });

  it("PairingLinkRefused: the token screen says why", async () => {
    history.replaceState(null, "", "/#pair=ZZZZZ-ZZZZZ");
    const { result } = renderHook(() => useAgent());
    await waitFor(() => expect(result.current.state.authRequired).toBe(true));
    expect(result.current.state.authMessage).toBe(CODE_REFUSED);
    expect(sockets).toEqual([]);
  });

  it("AlreadyConnectedBrowserKeepsItsAccess, PairingLinkRefused: a browser whose token works keeps it, and does not spend the code", async () => {
    storeToken("shared");
    history.replaceState(null, "", "/#pair=ABCDE-12345");
    const { result } = renderHook(() => useAgent());
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("shared"));
    expect(presented).toEqual([]);
    expect(storedToken()).toBe("shared");
    expect(result.current.state.authRequired).toBe(false);
  });

  it("a device removed earlier is paired again by a new code", async () => {
    storeToken("removed");
    history.replaceState(null, "", "/#pair=ABCDE-12345");
    renderHook(() => useAgent());
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("device-token"));
  });

  it("a code scanned into the tab already open is settled without a reload", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => sockets.at(-1)!.onclose?.(new CloseEvent("close", { code: 4401 })));
    await waitFor(() => expect(result.current.state.authRequired).toBe(true));
    act(() => {
      history.replaceState(null, "", "/#pair=ABCDE-12345");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("device-token"));
    expect(result.current.state.authRequired).toBe(false);
  });

  it("HostFragmentLeftAlone: an embedded widget neither reads nor changes the page's fragment", async () => {
    history.replaceState(null, "", "/#pair=ABCDE-12345");
    renderHook(() => useAgent("http://server.test", "host-token", true));
    await settle();
    expect(location.hash).toBe("#pair=ABCDE-12345");
    expect(presented).toEqual([]);
    expect(tokenOf(sockets[0]?.url)).toBe("host-token");
  });

  it("leaves any other fragment alone", async () => {
    history.replaceState(null, "", "/#pairing-notes");
    renderHook(() => useAgent());
    await settle();
    expect(location.hash).toBe("#pairing-notes");
    expect(presented).toEqual([]);
  });
});

describe("the token screen", () => {
  it("CodeTypedOnTheTokenScreen: a code is exchanged, pressed twice or not", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => {
      result.current.submitToken("ABCDE-12345");
      result.current.submitToken("ABCDE-12345");
    });
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("device-token"));
    expect(presented).toEqual(["ABCDE-12345"]);
  });

  it("a refused code is said, and is not kept as a token", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => result.current.submitToken("zzzzz zzzzz"));
    await waitFor(() => expect(result.current.state.authMessage).toBe(CODE_REFUSED));
    expect(storedToken()).toBeNull();
  });

  it("a configured token that looks like a code still signs in", async () => {
    valid.tokens = ["hunter2020"];
    const { result } = renderHook(() => useAgent());
    act(() => result.current.submitToken("hunter2020"));
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("hunter2020"));
  });

  it("a token is used as it is", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => result.current.submitToken("shared"));
    await waitFor(() => expect(tokenOf(sockets.at(-1)?.url)).toBe("shared"));
    expect(presented).toEqual([]);
  });
});
