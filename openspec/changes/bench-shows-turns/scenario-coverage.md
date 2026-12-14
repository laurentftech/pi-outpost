# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| TurnsAreCountedOnPassedTrials | covered | `server/test/bench.test.ts`: the rows of the Markdown report, of the page and of the comparison, for a task passed on every trial, on some, never, and not run |
| TurnsAreDrawnOnOneScale | covered | `server/test/bench.test.ts`: the length of the bars across three panels, the task never passed without one, the one not run |
| AnUnfinishedRunIsSaid | covered | `server/test/bench.test.ts`: named with the count, and silent once every task has run |
| AFailureCostsTurnsToo | covered | `server/test/bench.test.ts`: the overall panel, its tooltip with the plain sum, and the column of the Markdown report |
| WhatAModelWritesIsShownBesideItsTurns | covered | `server/test/bench.test.ts`: the panel, its tooltip and the column of the Markdown report, for the two kinds of model |
