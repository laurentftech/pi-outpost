/**
 * Raise a system notification: the browser hands it to Windows, macOS or the Linux desktop.
 * False when this browser refuses to build one (Chrome on Android does, even with permission).
 */
export function raiseSystemNotification(title: string, options: NotificationOptions, onOpen?: () => void): boolean {
  try {
    const notification = new Notification(title, options);
    // Without this a click only dismisses it in some browsers.
    notification.onclick = () => {
      window.focus();
      onOpen?.();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

export type NotificationStatus = NotificationPermission | "unavailable";

/** A browser offers notifications only on HTTPS or on this machine's own address. */
export function notificationStatus(): NotificationStatus {
  return typeof Notification === "undefined" || window.isSecureContext === false ? "unavailable" : Notification.permission;
}

export const NOTIFICATION_EXPLANATION: Record<NotificationStatus, string> = {
  default: "Get a system notification when an agent needs you and its conversation is not in front of you.",
  granted: "On. You are told when an agent needs you and its conversation is not in front of you. To turn them off, use the browser's settings for this site.",
  denied: "Blocked by the browser. Allow notifications in its settings for this site.",
  unavailable: "Not available here: the browser must support them, and the address must be HTTPS or localhost.",
};

/** Said on the window once the browser has answered: Settings and the offer may both be on screen. */
export const NOTIFICATIONS_DECIDED = "pi-outpost:notifications-decided";

export const raiseTestNotification = () =>
  raiseSystemNotification("Notifications are on", { body: "You will be told when the agent needs you.", tag: "pi-outpost:test" });

/** Ask the browser, and show one when it agrees. Only ever on the user's own click. */
export async function turnOnNotifications(): Promise<NotificationStatus> {
  const answer = await Notification.requestPermission();
  if (answer !== "default") window.dispatchEvent(new Event(NOTIFICATIONS_DECIDED));
  return answer === "granted" && !raiseTestNotification() ? "unavailable" : answer;
}

/**
 * Whether the user is at this page. A page left on screen beside the window they work in, or behind
 * it, is still "visible" to the browser. In a frame, the focus may be in the page around it: there,
 * being on screen is all that can be told.
 */
export const isInForeground = () => document.visibilityState === "visible" && (window.parent !== window || document.hasFocus());
