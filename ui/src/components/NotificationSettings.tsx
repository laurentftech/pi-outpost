/** Settings: whether the browser may raise system notifications, and the one place that asks for it. */
import { useState } from "react";
import { raiseSystemNotification } from "../util/systemNotification";

const BUTTON =
  "mt-2 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800";

type Status = NotificationPermission | "unavailable";

/** A browser offers notifications only on HTTPS or on this machine's own address. */
function currentStatus(): Status {
  return typeof Notification === "undefined" || window.isSecureContext === false ? "unavailable" : Notification.permission;
}

const EXPLANATION: Record<Status, string> = {
  default: "Get a system notification when the agent needs you while this page is in the background.",
  granted: "On. You are told when the agent needs you while this page is in the background. To turn them off, use the browser's settings for this site.",
  denied: "Blocked by the browser. Allow notifications in its settings for this site.",
  unavailable: "Not available here: the browser must support them, and the address must be HTTPS or localhost.",
};

export function NotificationSettings() {
  const [status, setStatus] = useState<Status>(currentStatus);

  const tryOne = () => {
    const shown = raiseSystemNotification("Notifications are on", {
      body: "You will be told when the agent needs you.",
      tag: "pi-outpost:test",
    });
    if (!shown) setStatus("unavailable");
  };

  const turnOn = async () => {
    const answer = await Notification.requestPermission();
    setStatus(answer);
    if (answer === "granted") tryOne();
  };

  return (
    <section className="mt-4" data-testid="notification-settings">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Notifications</h3>
      <p role="status" className="text-xs text-zinc-600 dark:text-zinc-400">{EXPLANATION[status]}</p>
      {status === "default" && <button type="button" onClick={() => void turnOn()} className={BUTTON}>Turn on notifications</button>}
      {status === "granted" && <button type="button" onClick={tryOne} className={BUTTON}>Send a test notification</button>}
    </section>
  );
}
