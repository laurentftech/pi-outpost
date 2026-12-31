/**
 * Raise a system notification: the browser hands it to Windows, macOS or the Linux desktop.
 * False when this browser refuses to build one (Chrome on Android does, even with permission).
 */
export function raiseSystemNotification(title: string, options: NotificationOptions): boolean {
  try {
    const notification = new Notification(title, options);
    // Without this a click only dismisses it in some browsers.
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}
