# Scenario coverage — local-model-bench

One capability, `local-model-bench`, 22 scenarios. Every test is in `server/test/bench.test.ts`;
the quoted name is the test's title. "a trial is a real pi-outpost turn" starts this pi-outpost
from source as `pi-outpost bench` does, against an in-test OpenAI-compatible server, and reads back
the graded outcome, the transcript and the requests the model received.

Not covered by an automated test: a real model on a real vLLM. The benchmark was run by hand
against a fake vLLM from a bundle of the server built as the npm package builds it (`bench check`: the endpoint probe, the
toolchains, four smoke trials with their transcripts). The fake answers every task the same way,
so only `c1-mail-total` passes, as expected.

## local-model-bench

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AConfigurationIsDeclaredToPi | covered | `server/test/bench.test.ts`, "a configuration is read, and pi's models.json declares it under the bench provider": API, key, compat defaults, model id and context window. |
| AConfigurationErrorNamesItsField | covered | `server/test/bench.test.ts`, "a configuration error names its field": the four invalid cases, each matched against the field name. |
| ResultsKeepNoEndpointAddressOrKey | covered | `server/test/bench.test.ts`, "results keep neither the endpoint's address nor its key". |
| TheEndpointIsCheckedBeforeAnyTask | covered | `server/test/bench.test.ts`, "the endpoint must serve the model, with at least the planned context": served, too small (`max-model-len`), other model (listed), 401 (`apiKey`), refused connection. |
| EveryShippedTaskLoads | covered | `server/test/bench.test.ts`, "every shipped task loads, and each criterion and language has tasks". |
| TasksAreSelectedByIdTagOrCriterion | covered | `server/test/bench.test.ts`, "filters select by id, tag or criterion". |
| ATaskSpecErrorNamesItsFile | covered | `server/test/bench.test.ts`, "a task spec error names the task file and its field". |
| AFingerprintIgnoresLineEndings | covered | `server/test/bench.test.ts`, "a fingerprint ignores line endings and follows any change to a file or its name". |
| HiddenTestsSeparateSolvedFromUnsolved | covered | `server/test/bench.test.ts`, "the C5 hidden tests fail on the shipped code and pass on a reference solution", with `bench/references/`. A task whose toolchain is missing on the CI machine is reported as a diagnostic; all five ran here. |
| ATrialIsARealPiOutpostTurn | covered | `server/test/bench.test.ts`, "a trial is a real pi-outpost turn: the model's tool call runs in the task's workspace and the answer is graded". |
| TheStreamIsReadLineByLine | covered | `server/test/bench.test.ts`, "the answer, tool calls and usage are read from print mode's JSON" and "lines are split on LF only, across chunks and multi-byte characters". |
| TheTrialConfigurationPointsAtItsWorkspace | covered | `server/test/bench.test.ts`, "a trial's pi-outpost configuration points at its own workspace". |
| TheChildFindsItsLoader | covered | `server/test/bench.test.ts`, "the child's node loaders are resolved absolutely, since it runs in another directory"; the real child is started that way in "a trial is a real pi-outpost turn". |
| ChecksReadDocumentsAsTheAgentDoes | covered | `server/test/bench.test.ts`, "Word and PowerPoint checks read documents as the agent's extractors do". |
| AnswerChecksReadPhrasesAndNumbers | covered | `server/test/bench.test.ts`, "text is compared without case, width or spacing differences", "numbers are read in French and English writing", "answer checks: phrases, excluded phrases, numbers and tool calls". |
| ToolchainsAreFoundOnTheMachine | covered | `server/test/bench.test.ts`, "toolchains are found in order, and Java needs both javac and java". |
| ResultsAreAppendedAndReadBack | covered | `server/test/bench.test.ts`, "results are appended per configuration and read back, a damaged line reported". |
| TheReportCountsCurrentTasksOnly | covered | `server/test/bench.test.ts`, "the report counts current task versions only, and no skipped trial". |
| StatisticsAreExact | covered | `server/test/bench.test.ts`, "Wilson interval and exact sign test" and "a paired comparison counts only the tasks both configurations ran". |
| ReportAndCompareFromTheCommandLine | covered | `server/test/bench.test.ts`, "report and compare are rebuilt from a results folder" and "a comparison report names both configurations and the sign test". |
| ListShowsTheTasks | covered | `server/test/bench.test.ts`, "list shows the shipped tasks". |
| UsageErrorsExitTwo | covered | `server/test/bench.test.ts`, "usage errors exit 2 and say what is wrong". |
