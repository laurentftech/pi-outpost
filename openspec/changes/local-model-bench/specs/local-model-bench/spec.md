## ADDED Requirements

### Requirement: BenchConfigurations

`pi-outpost bench` SHALL rank *configurations*, each described in a JSON file: an id, the model,
its quantization, how it is served (engine, hardware), an OpenAI-compatible endpoint (base URL,
model id, optional key) and the context and output token limits. A configuration error SHALL name
its field. Results SHALL NOT contain the endpoint's address or key.

#### Scenario: AConfigurationIsDeclaredToPi
- **GIVEN** a valid configuration file
- **WHEN** it is read
- **THEN** pi's `models.json` declares its model under the `bench` provider with `openai-completions`, the key as given, and the developer role and reasoning effort switched off unless the configuration turns them on

#### Scenario: AConfigurationErrorNamesItsField
- **GIVEN** a configuration with an invalid id, `maxTokens` not below `contextWindow`, a base URL without scheme, or no `serving.hardware`
- **WHEN** it is read
- **THEN** it is refused, and the message names that field

#### Scenario: ResultsKeepNoEndpointAddressOrKey
- **GIVEN** a configuration with a literal key
- **WHEN** its public form is written to results
- **THEN** neither the address nor the key appears, and the model id does

#### Scenario: TheEndpointIsCheckedBeforeAnyTask
- **GIVEN** an endpoint that does not answer, answers 401, serves another model, or reports a context length below `contextWindow`
- **WHEN** `check` or `run` starts
- **THEN** it stops before any task, saying which, and names `--max-model-len` for the context case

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
- **GIVEN** an endpoint whose model calls `read` on `devis.eml`, then answers with the total
- **WHEN** a trial of `c1-mail-total` runs
- **THEN** the tool call is recorded without error, the answer and summed usage are read, the model was offered pi-outpost's tools, the transcript is kept, and the trial passes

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
