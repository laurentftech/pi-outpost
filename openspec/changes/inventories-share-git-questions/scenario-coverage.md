# Scenario coverage

| Scenario | Coverage | Assertion evidence |
| --- | --- | --- |
| OverlappingInventoriesShareTheirQuestions | covered | `server/test/resourceInventoryCost.test.ts` — `OverlappingInventoriesShareTheirQuestions` counts the real git processes: one for three simultaneous questions, one each when asked in turn or different, and a shared failure that is not kept. |
| ASlowInventoryNamesItsSlowestCommand | covered | `server/test/resourceInventoryCost.test.ts` — `ASlowInventoryNamesItsSlowestCommand` requires one report naming a command that ran, its folder and duration, and none without git. `server/test/sessionInventoryGrace.test.mjs` reads the log line of a real slow inventory. |
| ALateStartIsLoggedOnce | covered | `server/test/extensionsBoundLog.test.mjs` — `ALateStartIsLoggedOnce` boots a server with a four-second extension and counts both lines in its log. |
