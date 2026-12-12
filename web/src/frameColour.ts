/**
 * Paints the browser's frame (an installed window's title bar, a phone's address bar) with the
 * page's own background. The theme can be chosen in the app, against the system's, so the colour is
 * read from the page each time `data-theme` changes. Standalone only: a widget owns no host's frame.
 */
export function followPageBackground() {
  const paint = () => {
    const colour = getComputedStyle(document.body).backgroundColor;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute("content", colour);
  };
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}
