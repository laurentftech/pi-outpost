/**
 * The document an interactive page (`present_page`) is drawn in.
 *
 * Two frames, one in the other, both with an opaque origin. The outer one is ours and holds no
 * script: it carries the policy, which the page inherits, and `frame-src 'none'`, which a page
 * cannot be held to by its own policy: that it may not take its frame to another address, the one
 * request a page without network could still make. What remains is WebRTC, which no policy blocks;
 * its constructors are removed, which stops a careless page and not a determined one.
 *
 * The page is written by the model and appears without being asked for, so it has less than a file
 * opened in the viewer: no network, no popup, no link out.
 */

/** Page → application. Told apart from any other window by where it comes from, never by its content. */
export const PAGE_MESSAGE = {
  /** `{ type, height }`: the content's height. */
  HEIGHT: "pi-outpost:page-height",
  /** `{ type, message }`: an error of the page's own script, or a load the policy refused. */
  ERROR: "pi-outpost:page-error",
  /** `{ type }`: Escape, which the frame's focus keeps from the application. */
  ESCAPE: "pi-outpost:page-escape",
  /** Application → page: `{ type, theme }`. */
  THEME: "pi-outpost:page-theme",
} as const;

export const PAGE_FRAME_SANDBOX = "allow-scripts allow-forms";

/** Where the vendored D3 is served from: `web/public/vendor/d3/`. */
export function d3Url(serverUrl: string, base: string = window.location.href): string {
  return new URL(`${serverUrl}/vendor/d3/d3.min.js`, base).href;
}

/** Whether a page uses D3: 280 kB to read for nothing otherwise. */
export const usesD3 = (html: string): boolean => /\bd3\b/.test(html);

const attribute = (value: string): string => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const STYLE = `
:root { color-scheme: light; --bg: #ffffff; --fg: #191919; --muted: #666666; --line: #e7e7e7; --axis: #c2c2c2; --soft: #f9f9f9; --accent: #257de0;
  --c1: #257de0; --c2: #f47230; --c3: #00b894; --c4: #f2a600; --c5: #ee7fac; --c6: #008a17; --c7: #6a4ce2; --c8: #ec4647; }
:root[data-theme="dark"] { color-scheme: dark; --bg: #191919; --fg: #efefef; --muted: #9c9c9c; --line: #303030; --axis: #474747; --soft: #242424; --accent: #338ced;
  --c1: #338ced; --c2: #e76624; --c3: #00a888; --c4: #d28e05; --c5: #e24d8b; --c6: #0aac23; --c7: #9887ef; --c8: #eb6263; }
*, *::before, *::after { box-sizing: border-box; }
html { background: var(--bg); }
body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.5 system-ui, sans-serif; accent-color: var(--accent); }
#page { display: flow-root; padding: 12px; overflow-x: auto; }
#page > * { margin: 0 0 12px; }
#page > *:last-child { margin-bottom: 0; }
h1, h2, h3 { font-size: 15px; line-height: 1.3; font-weight: 600; }
svg, canvas, img { display: block; max-width: 100%; }
svg { height: auto; }
svg text { fill: var(--fg); font: 12px system-ui, sans-serif; }
svg .domain { stroke: var(--axis); }
svg .tick line { stroke: var(--line); }
svg .tick text { fill: var(--muted); }
label { display: inline-flex; align-items: center; gap: 8px; }
input[type="range"] { width: min(220px, 50vw); }
button, select, input:not([type="range"], [type="checkbox"], [type="radio"], [type="color"]) { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--axis); border-radius: 6px; padding: 4px 10px; }
button:hover { background: var(--soft); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
output { font-variant-numeric: tabular-nums; }
table { border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { border-bottom: 1px solid var(--line); padding: 4px 10px; text-align: left; }
th { color: var(--muted); font-weight: 500; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; }
.card { border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
.muted { color: var(--muted); }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--muted); font-size: 12px; }
`;

/** What the page tells the application, and the theme it hears from it. Before the page's own scripts. */
const RUNTIME = `(function () {
  ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"].forEach(function (name) { try { delete window[name]; } catch (e) {} });
  var app = window.parent === window ? null : window.parent.parent;
  function tell(message) { if (app && app !== window) app.postMessage(message, "*"); }
  window.addEventListener("error", function (event) {
    if (event.message) tell({ type: "${PAGE_MESSAGE.ERROR}", message: String(event.message) });
  });
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    tell({ type: "${PAGE_MESSAGE.ERROR}", message: String((reason && reason.message) || reason) });
  });
  document.addEventListener("securitypolicyviolation", function (event) {
    tell({ type: "${PAGE_MESSAGE.ERROR}", message: "Blocked, the page has no network: " + (event.blockedURI || event.violatedDirective) });
  });
  window.addEventListener("message", function (event) {
    if (event.source !== app || !event.data || event.data.type !== "${PAGE_MESSAGE.THEME}") return;
    document.documentElement.dataset.theme = event.data.theme === "dark" ? "dark" : "light";
    window.dispatchEvent(new Event("themechange"));
  });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !event.defaultPrevented) tell({ type: "${PAGE_MESSAGE.ESCAPE}" }); });
  // The policy stops a link from reaching its address, but the browser then shows an error in the
  // page's place. Held here instead, after the page's own handlers; "#id" would leave too, since a
  // srcdoc resolves it against the application's address. A page kept on its own keeps its links.
  if (app) {
    window.addEventListener("click", function (event) {
      var link = event.target && event.target.closest && event.target.closest("a[href], area[href]");
      var href = link && String(link.getAttribute("href") || "").trim();
      if (!link || event.defaultPrevented || /^javascript:/i.test(href)) return;
      event.preventDefault();
      if (href.charAt(0) === "#") { var target = document.getElementById(href.slice(1)); if (target) target.scrollIntoView(); }
      else tell({ type: "${PAGE_MESSAGE.ERROR}", message: "Link not opened, the page has no network: " + href });
    });
    window.addEventListener("submit", function (event) { event.preventDefault(); });
  }
  document.addEventListener("DOMContentLoaded", function () {
    var page = document.getElementById("page");
    var last = 0;
    function measure() {
      var height = Math.ceil(page.getBoundingClientRect().height);
      if (height > 0 && height !== last) { last = height; tell({ type: "${PAGE_MESSAGE.HEIGHT}", height: height }); }
    }
    new ResizeObserver(measure).observe(page);
    measure();
  });
})();`;

export interface InteractivePage {
  title: string;
  html: string;
  theme: "light" | "dark";
}

/** What a page may load: what it holds, and D3 from its one address. */
const policy = (d3?: string): string =>
  [
    "default-src 'none'",
    `script-src 'unsafe-inline'${d3 === undefined ? "" : ` ${d3}`}`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "font-src data:",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");

const policyTag = (d3?: string): string => `<meta http-equiv="Content-Security-Policy" content="${attribute(policy(d3))}">`;

/**
 * The page alone, as a document: what the inner frame draws, and what a download holds.
 * `d3` is the script's text, to hold it, or its address, to load it.
 */
export function pageDocument({ title, html, theme }: InteractivePage, d3?: { url: string } | { source: string }): string {
  const library = d3 === undefined ? "" : "url" in d3 ? `<script src="${attribute(d3.url)}"></script>` : `<script>${d3.source.replace(/<\/script/gi, "<\\/script")}</script>`;
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8">${policyTag(d3 !== undefined && "url" in d3 ? d3.url : undefined)}<meta name="viewport" content="width=device-width, initial-scale=1"><title>${attribute(title)}</title><style>${STYLE}</style><script>${RUNTIME}</script>${library}</head><body><div id="page">${html}</div></body></html>`;
}

/** The outer frame's document, for `srcdoc`. `d3` is the address the page may load it from. */
export function framedPage(page: InteractivePage, d3: string | undefined): string {
  const inner = pageDocument(page, d3 === undefined ? undefined : { url: d3 });
  return `<!doctype html><meta charset="utf-8">${policyTag(d3)}<style>html, body { margin: 0; height: 100%; overflow: hidden; } iframe { display: block; width: 100%; height: 100%; border: 0; }</style><iframe title="${attribute(page.title)}" sandbox="${PAGE_FRAME_SANDBOX}" srcdoc="${attribute(inner)}"></iframe>`;
}
