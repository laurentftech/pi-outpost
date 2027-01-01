# Scenario coverage — fold-agent-steps

| Scenario | Status | Evidence |
| --- | --- | --- |
| StepsShareOneRow | covered | `ui/src/App.test.tsx` — StepsShareOneRow, AFailureIsCounted: one row says how many, which and what failed; `e2e/folded-steps.spec.ts` — an agent's steps fold into one row while it works, and survive rough handling |
| UnfoldAndFold | covered | `ui/src/App.test.tsx` — UnfoldAndFold: the row shows the cards in place, keeps their state, and hides them again; `e2e/folded-steps.spec.ts` — an agent's steps fold into one row while it works, and survive rough handling |
| AFailureIsCounted | covered | `ui/src/App.test.tsx` — StepsShareOneRow, AFailureIsCounted: one row says how many, which and what failed; `e2e/folded-steps.spec.ts` — an agent's steps fold into one row while it works, and survive rough handling |
| TheRowSaysHowLong | covered | `ui/src/App.test.tsx` — TheRowSaysHowLong: from the first request to the last result, by the host's times; `e2e/folded-steps.spec.ts` — the row's duration while the agent works |
| TheDurationSurvivesAReload | covered | `server/test/toolImagesWire.test.mjs` — a tool's picture reaches the browser with its end and in a later snapshot; one not drawn is counted (live times against the snapshot's); `server/test/convert.test.ts` — a finished call carries its request's start and its own end, and neither when unknown; `e2e/folded-steps.spec.ts` — the duration after a reload |
| TextSeparatesRows | covered | `ui/src/util/stepGroups.test.ts` — TextSeparatesRows: text, a prompt or an error ends the run |
| OneCallKeepsItsCard | covered | `ui/src/util/stepGroups.test.ts` — OneCallKeepsItsCard: a lone call is not grouped, with or without reasoning |
| AResultIsNotFolded | covered | `ui/src/App.test.tsx` — AResultIsNotFolded: a picture and an edit stay in sight; `e2e/folded-steps.spec.ts` — an agent's steps fold into one row while it works, and survive rough handling |
| ARunningCallIsShown | covered | `ui/src/App.test.tsx` — ARunningCallIsShown: counted in the row, on its own card once it lasts, then back in the row; `ui/src/useSlowSteps.test.ts` — ARunningCallIsShown: once it lasts, whatever streams meanwhile, and long enough to be read |
| ShortCallsDoNotFlicker | covered | `ui/src/util/stepGroups.test.ts` — ShortCallsDoNotFlicker: while the agent works, the last run has its row from its first call, running or not; `ui/src/useSlowSteps.test.ts` — ShortCallsDoNotFlicker: a call that ends early is never shown apart |
| AnOpenedCallIsKept | covered | `ui/src/App.test.tsx` — AnOpenedCallIsKept: a card opened while it ran does not fold under its reader; nor does one opened when it was the only step |
| AJumpUnfoldsTheRow | covered | `ui/src/App.test.tsx` — AJumpUnfoldsTheRow: the analysis panel lands on a folded call |
| EveryStepUnfolded | covered | `ui/src/App.test.tsx` — EveryStepUnfolded: chosen in the menu, kept across a reload, and not counted as hidden; `e2e/folded-steps.spec.ts` — an agent's steps fold into one row while it works, and survive rough handling |
