# Scenario coverage — poster-pan-limits

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AFittedPageCannotBeScrolledAway | covered | `e2e/mcp-poster-elements.spec.ts` — "AFittedPageCannotBeScrolledAway": unchanged by this change; 3000 px scrolled each way, the page edges measured against the view. |
| AZoomedPageKeepsTheViewFilled | covered | `e2e/mcp-poster-elements.spec.ts` — "AZoomedPageKeepsTheViewFilled": unchanged by this change; 3000 px scrolled each way, the page edges measured against the view. |
| ThePageDraggedByTheHandStays | covered | `e2e/mcp-poster-elements.spec.ts` — "ThePageDraggedByTheHandStays": four long drags each way with the space bar held, fitted and at four zoom steps; the page's edges are measured against the view, and a zoomed page does move. |
| APinchKeepsThePage | covered | `e2e/mcp-poster-elements.spec.ts` — "APinchKeepsThePage": one notch shrinks the page by less than half; 30 notches out stop at 10 %, 40 in at 400 %; edges measured each time; Fit restores the first width. |
