import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NotificationSettings } from "./NotificationSettings";

const raised: string[] = [];
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();

function stubNotification(permission: NotificationPermission, refuses = false) {
  vi.stubGlobal(
    "Notification",
    class {
      static permission = permission;
      static requestPermission = requestPermission;
      constructor(title: string) {
        if (refuses) throw new TypeError("Illegal constructor");
        raised.push(title);
      }
    },
  );
}

beforeEach(() => {
  raised.length = 0;
  requestPermission.mockReset();
  vi.stubGlobal("isSecureContext", true);
});
afterEach(() => vi.unstubAllGlobals());

const status = () => screen.getByRole("status").textContent;

describe("NotificationSettings", () => {
  // openlore: scenario=AllowNotifications spec=multi-project-workspaces
  it("AllowNotifications: asks on the click, then says they are on and shows one", async () => {
    stubNotification("default");
    requestPermission.mockResolvedValue("granted");
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Turn on notifications" }));

    fireEvent.click(await screen.findByRole("button", { name: "Send a test notification" }));
    expect(status()).toMatch(/^On\./);
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(raised).toEqual(["Notifications are on", "Notifications are on"]);
  });

  // openlore: scenario=OpeningSettingsDoesNotAsk spec=multi-project-workspaces
  it("OpeningSettingsDoesNotAsk: showing the section requests nothing", () => {
    stubNotification("default");
    render(<NotificationSettings />);
    expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeEnabled();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(raised).toEqual([]);
  });

  // openlore: scenario=BlockedNotificationsAreExplained spec=multi-project-workspaces
  it("BlockedNotificationsAreExplained: says where to allow them, with no button", () => {
    stubNotification("denied");
    render(<NotificationSettings />);
    expect(status()).toMatch(/Blocked by the browser.*settings for this site/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a refusal given at the prompt", async () => {
    stubNotification("default");
    requestPermission.mockResolvedValue("denied");
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole("button"));
    await vi.waitFor(() => expect(status()).toMatch(/Blocked/));
    expect(raised).toEqual([]);
  });

  // openlore: scenario=UnavailableNotificationsAreExplained spec=multi-project-workspaces
  it("UnavailableNotificationsAreExplained: no API, an insecure address, or a browser that refuses to show one", () => {
    vi.stubGlobal("Notification", undefined);
    const missing = render(<NotificationSettings />);
    expect(status()).toMatch(/Not available here/);
    expect(screen.queryByRole("button")).toBeNull();
    missing.unmount();

    stubNotification("default");
    vi.stubGlobal("isSecureContext", false);
    const insecure = render(<NotificationSettings />);
    expect(status()).toMatch(/Not available here/);
    expect(screen.queryByRole("button")).toBeNull();
    insecure.unmount();

    vi.stubGlobal("isSecureContext", true);
    stubNotification("granted", true);
    render(<NotificationSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(status()).toMatch(/Not available here/);
  });
});
