# Scenario coverage — extension-apps

The browser tests of `e2e/extension-apps.spec.ts` drive `examples/rag-scope-app` in the running app, asked for by a
scripted model, once in the embedded runtime and once with a real `pi --mode rpc` child.

## extension-apps

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AMalformedRegistrationIsRefused | covered | `server/test/extensionApps.test.ts`, "a malformed registration is refused": a path as identifier and a number as page both answer `ok: false`. |
| AnRpcExtensionAnswersUnchanged | covered | `e2e/extension-apps.spec.ts`, "rpc runtime": the three browser tests run against a real pi child with the same extension file. `server/test/extensionAppRelay.test.ts`, "pages, calls, failures and pushes cross…", a page over 1 MB included. |
| ASessionReplacedInTheChildConnectsAgain | covered | `server/test/extensionAppRelay.test.ts`, "extensions loaded again take over…". `e2e/extension-apps.spec.ts`, "monkey…" under rpc opens an app after a new session. |
| OnlyTheChildMayConnect | covered | `server/test/extensionAppRelay.test.ts`, "a connection without the token is closed…": wrong token, oversized and non-JSON greetings. |
| TheRelayTokenLeavesTheEnvironment | covered | `server/test/extensionAppRelay.test.ts`, "pages, calls, failures and pushes cross, and the token leaves the environment". |
| AnAppIsDrawnInTheConversation | covered | `e2e/extension-apps.spec.ts`, "the reader chooses a scope by hand…": the page shows its extension's state in the card. |
| AResultOnlyNamesAnApp | covered | `server/test/extensionApps.test.ts`, "a result only names an app: any page it carries is left out". |
| AnAppNobodyProvidesSaysSo | covered | `server/test/extensionApps.test.ts`, "an app nobody registered…": the reason. `ui/src/components/ExtensionAppFrame.test.tsx`, "says why there is no page…": the reason and the text in the card. |
| AReopenedConversationDrawsTheAppAgain | covered | `e2e/extension-apps.spec.ts`, "the reader chooses a scope by hand…": after a reload, the card shows the scope in force and its search answers. |
| FoldingKeepsThePage | covered | `e2e/extension-apps.spec.ts`, "monkey…": after six folds, an unapplied selection and its status are still there. |
| APageCallsItsExtension | covered | `server/test/extensionApps.test.ts`, "a registered app gives its page and answers its page's calls". `e2e/extension-apps.spec.ts`: the graph follows the depth, 1, 3 then 7 documents. |
| AFailingCallSaysWhy | covered | `server/test/extensionApps.test.ts`, "…an extension that throws, are refusals that say why". `ui/src/util/extensionAppBridge.test.ts`, "carries a call to the extension and its answer, or its failure, back". |
| ACallThatNeverEndsIsGivenUp | covered | `server/test/extensionApps.test.ts`, "a call that never ends is given up, and the extension is told". |
| TheExtensionPushesData | covered | `server/test/extensionApps.test.ts`, "a push names the app and, when given, the one page it is for". `ui/src/useAgent.test.ts`, "gives an app's pushed data to the pages it is for". `e2e/extension-apps.spec.ts`, "monkey…": a scope applied in one card shows in the other. |
| TheAgentSeesWhatThePageDecided | covered | `e2e/extension-apps.spec.ts`, "…the agent's next search is held to it": TST-3 is returned, TST-1, a match out of scope, is not. |
| AnAppMayKeepItsStateInTheSession | covered | `server/test/extensionApps.test.ts`, "a scope applied from the page is the one its session reopens with". |
| AnMcpAppsPageConnects | covered | `ui/src/util/extensionAppBridge.test.ts`, "opens with the SDK's client: theme, then the result's data". |
| ThePageReachesNothingElse | covered | `e2e/extension-apps.spec.ts`, "a page reaches neither the application nor the network…": the page itself reports both refusals. |
| APageThatLeavesItsFrameIsClosed | covered | `e2e/extension-apps.spec.ts`, "…one that leaves its frame is closed". `ui/src/util/extensionAppBridge.test.ts`, "answers nothing once closed". |
| AMethodNotOfferedIsRefused | covered | `ui/src/util/extensionAppBridge.test.ts`, "puts a message in the draft, and refuses what is not offered". |
| ThePageProposesTextForTheDraft | covered | `e2e/extension-apps.spec.ts`, "the reader chooses a scope by hand…": the composer holds the earlier draft, then the proposed text. |

## tool-result-presentations

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| A user opens a code-search hit | covered | Unchanged: `ui/src/presentations/views.test.tsx` and `ui/src/presentations/actions.test.ts`. |
| A presentation names an unknown action | covered | Unchanged: `ui/src/presentations/actions.test.ts`. |
| An extension app's page calls out | covered | `ui/src/components/ExtensionAppFrame.test.tsx`, "lets the page reach its own extension only": the call carries the card's own app and tool call, whatever the page says. |
