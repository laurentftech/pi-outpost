# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/interactive-pages/specs` (15 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheAgentDrawsAPage | covered | `e2e/interactive-pages.spec.ts` — "the reader handles the page, enlarges it, keeps it, and finds it again": the curve's path is compared before and after the slider; `server/test/interactivePageTool.test.ts` |
| ThePageToolNeedsNoSearch | covered | `server/test/interactivePageTool.test.ts` — "is offered from the start, not behind tool_search"; `server/test/piOutpostTools.test.ts` lists it for the other runtime |
| AReopenedConversationDrawsThePageAgain | covered | `e2e/interactive-pages.spec.ts` — same walk, after a reload |
| ThePageWorksInTheWidget | covered | `e2e/interactive-pages.spec.ts` — "in the widget on another site, a page loads D3 from the server, works and is kept" |
| APageThatCannotWorkIsRefused | covered | `server/test/interactivePageTool.test.ts` — each refusal and its reason, and what is left alone; `e2e/interactive-pages.spec.ts` — "a refused page is not drawn, and the agent reads why"; `ui/src/components/InteractivePageFrame.test.tsx` |
| ThePageReachesNothing | covered | `e2e/interactive-pages.spec.ts` — "a page reaches neither the network, nor the application, and cannot leave its frame": a real server counts what it receives; `ui/src/components/InteractivePageFrame.test.tsx` reads the policy of both frames |
| ALinkDoesNotReplaceThePage | covered | `e2e/interactive-pages.spec.ts` — "a link or a form of the page sends nothing, and leaves the page in place" |
| ThePageIsAsHighAsItsContent | covered | `e2e/interactive-pages.spec.ts` — "a page as high as its window does not grow without end" |
| ThePageFollowsTheTheme | covered | `e2e/interactive-pages.spec.ts` — "the page follows the theme without losing what the reader did in it" |
| AFormulaInTheTextIsDrawn | covered | `e2e/interactive-pages.spec.ts` — "a formula of the page's text is drawn, here and in the downloaded file"; `ui/src/util/pageFormulas.test.ts` — "draws the formulas of the text, and leaves scripts and code as written" |
| AnAmountIsNotAFormula | covered | `e2e/interactive-pages.spec.ts` — same page; `ui/src/util/pageFormulas.test.ts` — "leaves amounts of money alone" |
| TheReaderEnlargesAndKeepsThePage | covered | `e2e/interactive-pages.spec.ts` — the downloaded file is opened alone in a browser |
| TheSourceStaysReachable | covered | `ui/src/components/InteractivePageFrame.test.tsx` — "shows its source on request" |
| AnErrorOfThePageIsShown | covered | `e2e/interactive-pages.spec.ts` — "a page that fails says so, and the reader can ask for a correction" |
| TheExportNamesThePage | covered | `ui/src/export/conversationHtml.test.ts` — "names an interactive page, and holds its source as text" |
