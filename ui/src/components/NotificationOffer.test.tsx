import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationOffer } from "./NotificationOffer";
import { NotificationSettings } from "./NotificationSettings";

const raised: string[] = [];
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();
let answered: NotificationPermission;
const offer = () => screen.queryByTestId("notification-offer");
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** The page opened again: the same browser, a new application. */
function reopen() {
  cleanup();
  render(<NotificationOffer />);
}

beforeEach(() => {
  raised.length = 0;
  answered = "default";
  localStorage.clear();
  requestPermission.mockReset();
  requestPermission.mockImplementation(async () => (answered = "granted"));
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("Notification", class {
    static get permission() { return answered; }
    static requestPermission = requestPermission;
    constructor(title: string) { raised.push(title); }
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NotificationOffer", () => {
  // openlore: scenario=OfferedOnOpening spec=multi-project-workspaces
  it("OfferedOnOpening: at once, nothing asked before the click, then one test notification", async () => {
    render(<NotificationOffer />);
    expect(offer()).toHaveTextContent("Get a system notification when an agent needs you");
    expect(requestPermission).not.toHaveBeenCalled();
    // Not answered: still offered.
    reopen();
    click("Turn on notifications");
    await vi.waitFor(() => expect(offer()).toBeNull());
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(raised).toEqual(["Notifications are on"]);
  });

  // openlore: scenario=OfferedOnce spec=multi-project-workspaces
  it("OfferedOnce: declined, or the browser's own question closed, it does not come back", async () => {
    render(<NotificationOffer />);
    click("No thanks");
    expect(offer()).toBeNull();
    reopen();
    expect(offer()).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();

    localStorage.clear();
    requestPermission.mockResolvedValue("default");
    reopen();
    click("Turn on notifications");
    await vi.waitFor(() => expect(offer()).toBeNull());
    reopen();
    expect(offer()).toBeNull();
  });

  // openlore: scenario=NothingToOffer spec=multi-project-workspaces
  it("NothingToOffer: already allowed, blocked, or not available here", () => {
    for (answered of ["granted", "denied"] as const) {
      reopen();
      expect(offer(), answered).toBeNull();
    }
    answered = "default";
    vi.stubGlobal("isSecureContext", false);
    reopen();
    expect(offer()).toBeNull();
  });

  it("a browser that blocks says where to allow them", async () => {
    requestPermission.mockImplementation(async () => (answered = "denied"));
    render(<NotificationOffer />);
    click("Turn on notifications");
    await screen.findByText(/Blocked by the browser/);
    click("Close");
    expect(offer()).toBeNull();
  });

  it("allowed in Settings, or answered in another tab, it goes away", async () => {
    render(<NotificationOffer />);
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "pi-outpost:notification-offer-answered", newValue: "1" })));
    expect(offer()).toBeNull();
    reopen();
    render(<NotificationSettings />);
    fireEvent.click(screen.getAllByRole("button", { name: "Turn on notifications" }).at(-1)!);
    await vi.waitFor(() => expect(offer()).toBeNull());
    expect(screen.getByText(/^On\./)).toBeInTheDocument();
  });
});
