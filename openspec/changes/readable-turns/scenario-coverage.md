# Scenario coverage — readable-turns

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheReasoningIsFollowed | covered | `ui/src/components/ThinkingBlock.test.tsx` — TheReasoningIsFollowed: the latest finished sentence, and for how long; `ui/src/util/lastSentence.test.ts` — what counts as the last sentence; `e2e/readable-turns.spec.ts` — a turn says what it is about, for how long and what it wrote |
| ItFoldsOnceWritten | covered | `ui/src/components/ThinkingBlock.test.tsx` — ItFoldsOnceWritten: in sight while it lasts, folded after; a short one never opens; a choice holds; `e2e/readable-turns.spec.ts` — both tests of a turn |
| AReasoningReceivedAtOnceIsInSight | covered | `ui/src/components/ThinkingBlock.test.tsx` — AReasoningReceivedAtOnceIsInSight: after a second without another piece, until it is written, unless folded; `e2e/readable-turns.spec.ts` — a reasoning received in one piece is in sight while the model goes on, then folds |
| TheReasoningIsTimed | covered | `ui/src/useAgent.test.ts` — TheReasoningIsTimed: from its first piece to its last, kept when the finished message replaces it; `ui/src/components/ThinkingBlock.test.tsx` — TheReasoningIsTimed; `e2e/readable-turns.spec.ts` — no duration after a reload |
| TheReasoningIsReadable | covered | `ui/src/components/ThinkingBlock.test.tsx` — TheReasoningIsReadable: unfolds into a list and coloured code, and folds back; `e2e/readable-turns.spec.ts` — read back from the session |
| ReasoningsStartUnfolded | covered | `ui/src/components/AssistantMessage.test.tsx` — ReasoningsStartUnfolded: with the preference, whole and foldable; a change of it applies to all; `ui/src/App.test.tsx` — ReasoningsStartUnfolded: chosen in the menu |
| ADraftIsNotDrawn | covered | `ui/src/components/ThinkingBlock.test.tsx` — ADraftIsNotDrawn: a diagram stays source, a picture is not fetched, HTML is not interpreted |
| TheTimeRuns | covered | `ui/src/App.test.tsx` — TheTimeRuns: each second, unannounced, and nothing under a second; `e2e/readable-turns.spec.ts` — the time while the model is held |
| AReloadKeepsTheTime | covered | `e2e/readable-turns.spec.ts` — a turn says what it is about, for how long and what it wrote, across a reload |
| AReloadKeepsTheBeginning | covered | `e2e/readable-turns.spec.ts` — the reasoning written before the reload is there, once, with what follows |
| TheFilesAreListed | covered | `ui/src/util/turnFiles.test.ts` — TheFilesAreListed: each file once, with the lines of all its edits; a document has none to state; `e2e/readable-turns.spec.ts` — the row and its list |
| AFileIsOneClickAway | covered | `e2e/readable-turns.spec.ts` — the file, its versions, and one deleted since |
| AFailureWritesNothing | covered | `ui/src/util/turnFiles.test.ts` — AFailureWritesNothing: a failed write, a read and a command alone give no row |
| ARunningTurnIsNotSummedUp | covered | `ui/src/util/turnFiles.test.ts` — ARunningTurnIsNotSummedUp: the turns before it keep theirs; `e2e/readable-turns.spec.ts` — no row while the model is held |
| CommandsAreMentioned | covered | `ui/src/util/turnFiles.test.ts` — CommandsAreMentioned: for the turn they ran in only; `ui/src/App.test.tsx` — CommandsAreMentioned, AFileOutsideTheProject: said in the list |
| AFileOutsideTheProject | covered | `ui/src/util/turnFiles.test.ts` — AFileOutsideTheProject; `ui/src/App.test.tsx` — CommandsAreMentioned, AFileOutsideTheProject: said in the list |
| AMissingPartKeepsThePage | covered | `ui/src/components/ViewerErrorBoundary.test.tsx` — AMissingPartKeepsThePage, by each browser's message; `e2e/readable-turns.spec.ts` — a page left open across an update still shows a source file, and offers to reload |
| ANamedLanguageIsColoured | covered | `ui/src/components/AssistantMessage.test.tsx` — ANamedLanguageIsColoured: a named fence is, one without a language is not, and the text is unchanged; `e2e/readable-turns.spec.ts` — coloured, named, and copied without the name |
