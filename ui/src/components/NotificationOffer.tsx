/**
 * Offers system notifications once: nobody looks in Settings for what they do not know exists.
 * It stays until it is answered, and any answer is for good; Settings keeps the choice open. The
 * browser is asked only on the user's click.
 */
import { useEffect, useState } from "react";
import { NOTIFICATION_EXPLANATION, NOTIFICATIONS_DECIDED, notificationStatus, type NotificationStatus, turnOnNotifications } from "../util/systemNotification";

const ANSWERED_KEY = "pi-outpost:notification-offer-answered";

const BUTTON = "rounded-md border px-2.5 py-1 font-medium";
const MAIN = "border-amber-500 bg-amber-400 text-zinc-900 hover:bg-amber-300";
const PLAIN = "border-amber-400 hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/50";

export function NotificationOffer() {
  /** "default" is the offer itself; the others say why it could not be taken up. */
  const [shown, setShown] = useState<NotificationStatus | null>(() =>
    notificationStatus() === "default" && !localStorage.getItem(ANSWERED_KEY) ? "default" : null,
  );

  useEffect(() => {
    // Allowed or refused in Settings, or answered in another tab: there is nothing left to offer.
    const decided = () => setShown((current) => (current === "default" ? null : current));
    const elsewhere = (event: StorageEvent) => {
      if (event.key === ANSWERED_KEY && event.newValue) decided();
    };
    window.addEventListener(NOTIFICATIONS_DECIDED, decided);
    window.addEventListener("storage", elsewhere);
    return () => {
      window.removeEventListener(NOTIFICATIONS_DECIDED, decided);
      window.removeEventListener("storage", elsewhere);
    };
  }, []);

  if (shown === null) return null;

  const accept = async () => {
    const answer = await turnOnNotifications();
    localStorage.setItem(ANSWERED_KEY, "1");
    setShown(answer === "denied" || answer === "unavailable" ? answer : null);
  };
  const decline = () => {
    localStorage.setItem(ANSWERED_KEY, "1");
    setShown(null);
  };

  return (
    <div
      data-testid="notification-offer"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
    >
      <p role="status">{shown === "default" ? "Get a system notification when an agent needs you and its conversation is not in front of you?" : NOTIFICATION_EXPLANATION[shown]}</p>
      {/* Right after the text: at the far end of a wide window, nobody sees them. */}
      <div className="flex flex-wrap gap-2">
        {shown === "default" ? (
          <>
            <button type="button" onClick={() => void accept()} className={`${BUTTON} ${MAIN}`}>
              Turn on notifications
            </button>
            <button type="button" onClick={decline} className={`${BUTTON} ${PLAIN}`}>
              No thanks
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setShown(null)} className={`${BUTTON} ${PLAIN}`}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}
