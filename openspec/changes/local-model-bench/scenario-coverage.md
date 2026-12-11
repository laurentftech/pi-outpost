# Scenario coverage — local-model-bench

One capability, `local-model-bench`, 29 scenarios. Every test is in `server/test/bench.test.ts`;
the quoted name is the test's title. "a trial is a real pi-outpost turn with production's declaration" declares
an in-test OpenAI-compatible server in a production-style agent directory, prepares the
configuration from it, starts this pi-outpost from source as `pi-outpost bench` does, and reads back
the graded outcome, the transcript and the requests the server received.

Not covered by an automated test: a real model on a real vLLM. The benchmark was run by hand
against a fake vLLM from a bundle of the server built as the npm package builds it (`bench check`: the endpoint probe, the
toolchains, four smoke trials with their transcripts). The fake answers every task the same way,
so only `c1-mail-total` passes, as expected.

## local-model-bench

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AConfigurationIsDeclaredToPi | covered | `server/test/bench.test.ts`, "an endpoint configuration is declared to pi under the bench provider": API, key, compat defaults, model id and context window. |
| AConfigurationErrorNamesItsField | covered | `server/test/bench.test.ts`, "a configuration error names its field": each invalid case matched against its field. |
| ResultsKeepNoEndpointAddressOrKey | covered | `server/test/bench.test.ts`, "results keep neither the endpoint's address nor its key, nor a local agent directory". |
| EveryShippedTaskLoads | covered | `server/test/bench.test.ts`, "every shipped task loads, and each criterion and language has tasks". |
| TasksAreSelectedByIdTagOrCriterion | covered | `server/test/bench.test.ts`, "filters select by id, tag or criterion". |
| ATaskSpecErrorNamesItsFile | covered | `server/test/bench.test.ts`, "a task spec error names the task file and its field". |
| AFingerprintIgnoresLineEndings | covered | `server/test/bench.test.ts`, "a fingerprint ignores line endings and follows any change to a file or its name". |
| HiddenTestsSeparateSolvedFromUnsolved | covered | `server/test/bench.test.ts`, "the C5 hidden tests fail on the shipped code and pass on a reference solution", with `bench/references/`. A task whose toolchain is missing on the CI machine is reported as a diagnostic; all five ran here. |
| ATrialIsARealPiOutpostTurn | covered | `server/test/bench.test.ts`, "a trial is a real pi-outpost turn with production's declaration: the model's tool call runs in the task's workspace and the answer is graded". |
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
| AProductionConfigurationNeedsNothingAboutTheServer | covered | `server/test/bench.test.ts`, "a production configuration names a model declared to pi, and needs nothing about the server". |
| AProductionModelRunsWithProductionsDeclaration | covered | `server/test/bench.test.ts`, "a production model runs with production's own declaration, keys and stored credentials": files compared byte for byte, URL, `authorization` and `x-team` headers, declared context, and the two refusals listing what is declared. |
| TheAgentDirectoryComesFromThePiConfig | covered | `server/test/bench.test.ts`, "a production configuration reads models.json from the agent directory --pi-config names": the message names `<pi-config dir>/office-agent/models.json`. |
| KeysResolveAsPiResolvesThem | covered | `server/test/bench.test.ts`, "keys and header values resolve as pi resolves them", against pi's models.md (`$NAME`, `${NAME}`, `$$`, `$!`, `!command`). |
| TheServerIsObservedNotRequired | covered | `server/test/bench.test.ts`, "a deployment that differs from the declaration is measured as it is, not refused": small context (accepted, reported, no "restart"/"lower it"), tool calls as text, none, and a gateway answering 404 on /models. |
| TheServersContextLengthIsUsedWhenNoneIsGiven | covered | `server/test/bench.test.ts`, "the server's context length is observed, and used when the configuration gives none": 32768 and 8192, and the two requests made. |
| ItStopsOnlyWhenNothingCouldRun | covered | `server/test/bench.test.ts`, "it stops only when nothing could run": other model listed, 401, refused connection, chat 500, unknown context. |
| TheReportShowsTheDeploymentAsServed | covered | `server/test/bench.test.ts`, "the report counts current task versions only, and no skipped trial": the row `| gemma-4-31b-awq | office/gemma | 131072 / 32768 | as-text |`. |
