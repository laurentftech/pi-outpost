/** Settings: whether the browser may raise system notifications, and the way to allow it. */
import { useEffect, useState } from "react";
import { NOTIFICATION_EXPLANATION, NOTIFICATIONS_DECIDED, notificationStatus, type NotificationStatus, raiseTestNotification, turnOnNotifications } from "../util/systemNotification";

const BUTTON =
  "mt-2 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800";

export function NotificationSettings() {
  const [status, setStatus] = useState<NotificationStatus>(notificationStatus);

  // Decided from the offer over the conversation, with this menu open.
  useEffect(() => {
    const decided = () => setStatus(notificationStatus());
    window.addEventListener(NOTIFICATIONS_DECIDED, decided);
    return () => window.removeEventListener(NOTIFICATIONS_DECIDED, decided);
  }, []);

  const tryOne = () => {
    if (!raiseTestNotification()) setStatus("unavailable");
  };

  const turnOn = async () => setStatus(await turnOnNotifications());

  return (
    <section className="mt-4" data-testid="notification-settings">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Notifications</h3>
      <p role="status" className="text-xs text-zinc-600 dark:text-zinc-400">{NOTIFICATION_EXPLANATION[status]}</p>
      {status === "default" && <button type="button" onClick={() => void turnOn()} className={BUTTON}>Turn on notifications</button>}
      {status === "granted" && <button type="button" onClick={tryOne} className={BUTTON}>Send a test notification</button>}
    </section>
  );
}
