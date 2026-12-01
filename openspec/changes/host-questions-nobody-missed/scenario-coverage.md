# Scenario coverage

Node plays the sandbox runner except in `e2e/sandbox-refusals-mxc-win.spec.ts`, which needs Windows 11
with MXC and is not run by CI: run there on 2026-12-01. Every scenario is also covered by a test CI runs.

| Scenario | Status | Evidence |
| --- | --- | --- |
| AnApprovedCommandRuns | covered | `e2e/sandbox-question-context.spec.ts`, "long sandbox request: Allow once": the file is written only after the click; `server/test/sandboxGrantsServer.test.mjs` for the result's grant |
| ARefusedRequestRunsNothing | covered | `e2e/sandbox-question-context.spec.ts`, "long sandbox request: Refuse": no file, the result is an error; `server/test/sandboxGrantBroker.test.ts` for the outcome |
| NoAnswerIsARefusal | covered | `server/test/sandboxGrantBroker.test.ts`, "NoAnswerIsARefusal": expired and aborted, one resolution each, nothing pending |
| NobodyToAskIsARefusal | covered | `server/test/sandboxGrantBroker.test.ts`, "NobodyToAskIsARefusal": both refused no earlier than the grace, the next at once; `server/test/workspaceResume.test.mjs` for what the agent reads |
| AClientBackInTimeIsAsked | covered | `server/test/workspaceResume.test.mjs`, "asked while its project's client is away": the real server and agent, the question in the first snapshot with over four minutes left; `server/test/sandboxGrantBroker.test.ts` for the grace no longer running; `e2e/sandbox-questions-away.spec.ts` in the app |
| ARefusalNobodyGaveIsAskedAgain | covered | `server/test/egressProxy.test.ts`, "ARefusalNobodyGaveIsAskedAgain": three real connections, two questions |
| TheFirstAnswerWins | covered | `server/test/sandboxGrantBroker.test.ts`, "TheFirstAnswerWins" |
| AQuestionEndsWithItsCommand | covered | `server/test/confinedBash.test.ts`, "AQuestionEndsWithItsCommand": a real connection through a real proxy, the command stopped by its limit; `e2e/sandbox-refusals-mxc-win.spec.ts`, "a command stopped on an unanswered host", under real MXC: the dialog closes |
| APushQuestionEndsWithItsGit | covered | `server/test/gitRelay.test.ts`, "APushQuestionEndsWithItsGit": two real requests to one registration, and a late yes |
| AQuestionNobodySawIsTold | covered | `server/test/workspaceResume.test.mjs`, "asked while its project's client is away": the other project's client sees it wait and gets no notice; `server/test/sandboxGrantBroker.test.ts` for one notice, kept until dismissed; `e2e/sandbox-questions-away.spec.ts`, "a question missed while away": drops, switches, a reload, a double click |
| AnUnansweredHostIsQuietForAWhile | covered | `server/test/sandboxGrantBroker.test.ts`, "AnUnansweredHostIsQuietForAWhile": until its time, and not after; `server/test/confinedBash.test.ts` for the output; `e2e/sandbox-refusals-mxc-win.spec.ts` under real MXC: the second command raises no question |
| ALongWaitCountsAsUnanswered | covered | `server/test/sandboxGrantBroker.test.ts`, "ALongWaitCountsAsUnanswered": both sides of the limit; `e2e/sandbox-refusals-mxc-win.spec.ts` at the real minute |
| DismissingAsksAgain | covered | `server/test/sandboxGrantBroker.test.ts`, "DismissingAsksAgain": dismissed, and a new session; `e2e/sandbox-refusals-mxc-win.spec.ts`: the dialog is back after the click |
| AnAnswerIsNotLostWithTheConnection | covered | `ui/src/components/SandboxGrantDialog.test.tsx`, "takes no answer while disconnected", each kind; `e2e/sandbox-questions-away.spec.ts`, "a dropped tab comes back": disabled, then answered |
| AReconnectingClientKeepsItsWorkspace | covered | `server/test/workspaceResume.test.mjs`, "a dropped client is bound again": the first message, the same conversation, a side session; `ui/src/useAgent.test.ts`, "after its connection drops": what the interface sends; `e2e/sandbox-questions-away.spec.ts` with its own reconnection |
| AClosedWorkspaceIsNotResumed | covered | `server/test/workspaceResume.test.mjs`, "a dropped client is bound again": one closed, and a directory never opened |
| AnEndedTurnIsNotShownAsWorking | covered | `server/test/workspaceResume.test.mjs`, "asked while its project's client is away": the other project's client is told waiting after the turn, then idle; it failed with "working" before the fix |
