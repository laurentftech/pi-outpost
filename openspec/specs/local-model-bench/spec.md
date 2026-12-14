# local-model-bench Specification

## Purpose

Rank configurations of models, local or hosted, on the work pi-outpost gives them: what is compared, how it is measured, the report it leaves, and how to bring tasks of one's own.

## Requirements

### Requirement: BenchConfigurations

`pi-outpost bench` SHALL rank *configurations*, each described in a JSON file: an id, the model,
its quantization, optionally what is known of its serving, and either a model already declared to
pi (`production`: `<provider>/<model id>` and an optional agent directory) or an OpenAI-compatible
endpoint (base URL, model id, optional key, optional context and output limits). A configuration
error SHALL name its field. Results SHALL NOT contain the endpoint's address or key, nor a local
agent directory.

#### Scenario: AConfigurationIsDeclaredToPi
- **GIVEN** an endpoint configuration
- **WHEN** its trials' models.json is built
- **THEN** it declares the model under the `bench` provider with `openai-completions`, the key as given, and the developer role and reasoning effort switched off unless the configuration turns them on

#### Scenario: AProductionConfigurationNeedsNothingAboutTheServer
- **GIVEN** a configuration with `production.model` and no serving details or limits
- **WHEN** it is read
- **THEN** it is accepted

#### Scenario: AConfigurationErrorNamesItsField
- **GIVEN** a configuration with an invalid id, `maxTokens` not below `contextWindow`, a base URL without scheme, a non-text serving field, both or neither of `production` and `endpoint`, a `production.model` without provider, or limits beside `production`
- **WHEN** it is read
- **THEN** it is refused, and the message names that field

#### Scenario: ResultsKeepNoEndpointAddressOrKey
- **GIVEN** a configuration with a literal key, or a production configuration with an agent directory
- **WHEN** its public form is written to results
- **THEN** neither the address, the key nor the directory appears, and the model does

### Requirement: BenchMeasuresDeploymentsAsTheyAre

The benchmark SHALL NOT require anything of the server. A `production` configuration SHALL run
its trials with a copy of the declaring agent directory's `models.json` and `auth.json`. Before
running, `check` and `run` SHALL observe the server — its reported context length and whether it
returns a requested tool call as a structured call — and record it with every result. They SHALL
stop only when nothing could run: the model is not declared, the server does not answer or
refuses the key, it lists other models but not this one, the model does not answer a chat
request, or the context length is neither given nor reported.

#### Scenario: AProductionModelRunsWithProductionsDeclaration
- **GIVEN** an agent directory whose models.json declares the model with a key from the environment, headers and limits, and an auth.json
- **WHEN** the configuration is prepared
- **THEN** the trials get both files unchanged, plan with the declared context, and the probe reaches the declared address with the resolved key and headers; a model or provider not declared is refused listing what is

#### Scenario: TheAgentDirectoryComesFromThePiConfig
- **GIVEN** a production configuration without `agentDir` and a `--pi-config` naming `agentDir`
- **WHEN** `bench check` runs
- **THEN** it reads models.json in that directory, resolved against the configuration file

#### Scenario: KeysResolveAsPiResolvesThem
- **WHEN** a key or header value is `$NAME`, `${NAME}`, `$$`, `$!`, a literal, or a `!command`
- **THEN** it resolves as pi does, and a command is left to pi

#### Scenario: TheServerIsObservedNotRequired
- **GIVEN** a server whose context length is below what pi plans with, one that writes tool calls as text, one that makes none, and a gateway that does not list models
- **WHEN** the configuration is prepared
- **THEN** each is accepted, the observation is recorded, no change to the server is asked for, and the context mismatch is reported as part of the result

#### Scenario: TheServersContextLengthIsUsedWhenNoneIsGiven
- **GIVEN** an endpoint configuration without limits, and a server reporting its context length
- **WHEN** the configuration is prepared
- **THEN** pi plans with that length and a quarter of it, at most 8192, per answer

#### Scenario: ItStopsOnlyWhenNothingCouldRun
- **WHEN** the server lists other models, refuses the key, does not answer, fails the chat request, or reports no context length to an endpoint configuration that gives none
- **THEN** preparation stops before any task and says why

#### Scenario: TheReportShowsTheDeploymentAsServed
- **GIVEN** results recorded with an observed server
- **WHEN** the report is built
- **THEN** it shows the model as run, the context pi planned with against the server's, and the tool-call observation

### Requirement: BenchTasks

Tasks SHALL be folders of data: a `task.json` (id starting with its criterion, criterion C1–C6,
level 1–3, prompt, declarative checks), files copied into the workspace, and hidden tests. Every
code task SHALL name its language. A task's fingerprint SHALL cover all its files and not depend
on line endings.

#### Scenario: EveryShippedTaskLoads
- **GIVEN** the tasks under `bench/tasks`
- **WHEN** they are loaded
- **THEN** every criterion C1–C6 has tasks, C5 covers Python, JavaScript, Java, C++ and Fortran, and some tasks are tagged `smoke`

#### Scenario: TasksAreSelectedByIdTagOrCriterion
- **WHEN** `--tasks` names an id, a tag or a criterion
- **THEN** only the matching tasks are loaded

#### Scenario: ATaskSpecErrorNamesItsFile
- **GIVEN** a task with a malformed id, a C5 task without language, no check, a check path escaping the task, an unknown program, or an unknown check kind
- **WHEN** it is parsed
- **THEN** it is refused naming the file or check

#### Scenario: AFingerprintIgnoresLineEndings
- **GIVEN** a task folder
- **WHEN** a file's line endings change from LF to CRLF
- **THEN** the fingerprint is unchanged, and it changes when a file's content or name changes

#### Scenario: HiddenTestsSeparateSolvedFromUnsolved
- **GIVEN** each code task whose toolchain is installed
- **WHEN** its hidden tests run on the files given, then on its reference solution
- **THEN** they fail first and pass second, and no hidden file is left in the workspace

### Requirement: BenchTrials

Each trial SHALL be one `pi-outpost -p - --json` turn of this same pi-outpost, in a fresh
temporary workspace holding the task's files, with grants refused, offline, and its own agent
directory. Its answer, tool calls and token usage SHALL be read from the JSON stream, its
transcript kept, and its outcome graded by the task's checks.

#### Scenario: ATrialIsARealPiOutpostTurn
- **GIVEN** a production agent directory declaring a model whose server calls `read` on `devis.eml`, then answers with the total
- **WHEN** the configuration is prepared and a trial of `c1-mail-total` runs
- **THEN** the server is observed returning structured tool calls, every agent request carries production's key and pi-outpost's tools, the tool call is recorded without error, the answer and summed usage are read, the transcript is kept, and the trial passes

#### Scenario: TheStreamIsReadLineByLine
- **GIVEN** print mode's JSON split in arbitrary chunks, with CRLF, U+2028 and multi-byte characters
- **WHEN** it is read
- **THEN** each line is one message, the answer is the last non-empty assistant text, tool calls pair start and end, and an error message is kept

#### Scenario: TheTrialConfigurationPointsAtItsWorkspace
- **GIVEN** a base pi-outpost configuration with its own working directory, workspaces, token and sandbox root
- **WHEN** a trial's configuration is built
- **THEN** it works in the trial's workspace only, and other settings are kept

#### Scenario: TheChildFindsItsLoader
- **GIVEN** this process runs under `--import tsx`
- **WHEN** a trial child is started in another directory
- **THEN** its loader specifiers are absolute, and relative or URL ones are left as they are

#### Scenario: ChecksReadDocumentsAsTheAgentDoes
- **GIVEN** a Word document and a deck
- **WHEN** `docx` and `pptx` checks run
- **THEN** content, headings and slide count are read with the extractors, and a wrong count, a missing heading or a missing file fails

#### Scenario: AnswerChecksReadPhrasesAndNumbers
- **WHEN** answer checks run
- **THEN** phrases match without case, width or spacing differences, excluded phrases fail, numbers are read in French and English formats, and a tool call counts only if one call succeeded

#### Scenario: ToolchainsAreFoundOnTheMachine
- **GIVEN** a machine where `python3` fails and `python` works, `javac` works and `java` does not
- **WHEN** toolchains are detected
- **THEN** Python is found through `python`, Java is absent, and a "Picked up" line is not taken for a version

### Requirement: BenchResultsAndReports

Results SHALL be appended, one JSON line per trial, one file per configuration. The report SHALL
count only trials of the current task versions, ignore skipped trials, and show rates with Wilson
95 % intervals. A comparison SHALL pair two configurations task by task with an exact sign test.

#### Scenario: ResultsAreAppendedAndReadBack
- **WHEN** results are appended and a damaged line is added
- **THEN** reading returns the valid records in order and reports the damaged line

#### Scenario: TheReportCountsCurrentTasksOnly
- **GIVEN** passes, fails, a result of an older task version and a skipped trial
- **WHEN** the report is built
- **THEN** the older result is counted as outdated, the skipped trial counts for nothing, and rates are per criterion and language

#### Scenario: StatisticsAreExact
- **WHEN** a Wilson interval, a sign test or a paired comparison is computed
- **THEN** known values are reproduced, and only tasks both configurations ran are paired

#### Scenario: ReportAndCompareFromTheCommandLine
- **GIVEN** a results folder with two configurations
- **WHEN** `bench report` and `bench compare` run
- **THEN** both name the configurations and exit 0

### Requirement: BenchCommand

`pi-outpost bench` SHALL list tasks, and SHALL exit 2 on a usage error with a message. The npm
package SHALL carry the tasks.

#### Scenario: ListShowsTheTasks
- **WHEN** `pi-outpost bench list` runs
- **THEN** it lists the shipped tasks

#### Scenario: UsageErrorsExitTwo
- **WHEN** an unknown subcommand, `--trials` on `check`, or `run` without a configuration is given
- **THEN** the exit code is 2

### Requirement: BenchHtmlReport

`pi-outpost bench report --html` SHALL write one self-contained HTML page that loads nothing from
the network. It SHALL show one panel for all tasks, one per criterion and one per language, each
with one bar per configuration, its pass rate and its 95 % interval, configurations in the same
order in every panel, and a table with the same values under each panel. It SHALL also show the
served observations and the pairwise task-by-task comparisons. Every name SHALL be escaped.

#### Scenario: TheHtmlReportChartsEveryCriterionAndLanguage
- **GIVEN** results of two configurations on a C1 task and a Fortran C5 task
- **WHEN** the HTML report is rendered
- **THEN** it has eight panels each with a table, the better configuration first, the interval in each bar's tooltip, the served observations and the pairwise comparison

#### Scenario: TheHtmlReportIsSafeAndOffline
- **GIVEN** a configuration whose model name is markup
- **WHEN** the HTML report is rendered
- **THEN** the name appears escaped, and the page references no external URL, import or `url()`

#### Scenario: ReportHtmlFromTheCommandLine
- **WHEN** `bench report --html` runs on a results folder
- **THEN** it exits 0 and prints an HTML document with the criterion panels

### Requirement: BenchOwnTasks

`--tasks-dir` SHALL add the tasks of each given folder to the shipped tasks. Two tasks with the
same id SHALL be refused with both folders named. `report` and `compare` SHALL name on stderr every
task whose results they left out because the suite does not hold it.

#### Scenario: OwnTasksJoinTheShippedSuite
- **GIVEN** a folder holding one task of its own
- **WHEN** `bench list` runs with `--tasks-dir` on that folder
- **THEN** it lists every shipped task and that task, and a tag filter selects it

#### Scenario: ReportNamesResultsItCannotPlace
- **GIVEN** a result for a task of one's own
- **WHEN** `bench report` runs without its `--tasks-dir`, then with it
- **THEN** the first names the task on stderr and ranks over the shipped suite, the second counts it with no warning

#### Scenario: DuplicateTaskIdIsRefused
- **GIVEN** a folder holding a task whose id is already shipped
- **WHEN** `bench list` runs with `--tasks-dir` on that folder
- **THEN** it exits 1 naming both folders

### Requirement: TheJavaThatRunsGoesWithTheOneThatCompiles

When the `java` first on the `PATH` is older than `javac`, the benchmark SHALL put the folder of that `javac`'s own JDK first on the `PATH` of the agent, SHALL run the hidden tests with that JDK's `java`, and SHALL say so. It SHALL change nothing on the machine, nor anything when `java` is as recent. Where no `java` can run what `javac` compiles, the tasks that need Java SHALL be skipped with a reason naming both versions.

#### Scenario: JavaRunsWhatJavacCompiles
- **GIVEN** a `PATH` with the `java` of Java 8 first, and the `javac` of a JDK 27
- **WHEN** a Java task is run
- **THEN** the agent finds the JDK's `java` first, and the hidden tests run with it; with a `java` as recent as `javac`, the `PATH` is left as it is

#### Scenario: AnUnusableJavaIsSkippedWithItsReason
- **GIVEN** the same `PATH`, and a JDK whose own `java` does not start
- **WHEN** toolchains are detected
- **THEN** Java is absent, and the reason names both versions

### Requirement: HiddenTestsIgnoreTheMachinesClassPath

The programs a check runs SHALL NOT be given the `CLASSPATH` of the machine, and SHALL be given the rest of its environment.

#### Scenario: TheMachinesClassPathIsLeftOut
- **GIVEN** a machine with a `CLASSPATH` that does not hold the current folder
- **WHEN** the hidden tests of a Java task run on a right solution
- **THEN** they pass

### Requirement: TheHtmlReportIsAscii

The HTML report SHALL hold ASCII characters alone, every other one written as a character reference, so that a shell that re-encodes what it redirects leaves it as it is.

#### Scenario: TheHtmlReportSurvivesARedirection
- **GIVEN** results whose configuration and model have accents
- **WHEN** the HTML report is written to the standard output, and redirected by a shell that re-encodes it
- **THEN** the page shows the same text as one written with `--out`
