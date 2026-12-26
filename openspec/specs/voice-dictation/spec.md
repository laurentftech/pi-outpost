# voice-dictation Specification

## Purpose

Turn speech into text in the composer, transcribed by the machine pi-outpost runs on or by a speech server the operator
names. Off until installed or set up, and saying where a recording goes and why dictation cannot start.

## Requirements

### Requirement: DictateIntoTheComposer

When voice is available, the composer SHALL offer a microphone button that starts and stops a recording made by the
browser. The transcript SHALL be inserted at the cursor, keeping the text already typed, and MUST NOT be sent to the
agent by itself. A recording SHALL be discardable, and the microphone SHALL be released as soon as recording ends,
however it ends.

#### Scenario: TheTranscriptJoinsTheDraft
- **GIVEN** a draft with the cursor between two words
- **WHEN** the user records a sentence and stops
- **THEN** the transcript is inserted at the cursor, the rest of the draft is unchanged, and no prompt is sent

#### Scenario: ADiscardedRecordingLeavesNothing
- **WHEN** the user discards a recording
- **THEN** the draft is unchanged, nothing is sent to the server, and the microphone is released

#### Scenario: AProjectSwitchKeepsTheTextWithItsProject
- **GIVEN** a transcription in progress for one project
- **WHEN** the user switches to another project before it returns
- **THEN** the transcript is not inserted into the other project's draft

#### Scenario: SilenceInsertsNothing
- **WHEN** the user records only silence
- **THEN** nothing is sent to be transcribed, the draft is unchanged, and the composer says no speech was heard

### Requirement: SayWhyDictationCannotStart

Where the server has voice enabled but the browser cannot record, the button SHALL be shown unavailable with the
reason. Where the server has voice disabled, the button SHALL be absent.

#### Scenario: APageWithoutASecureContext
- **GIVEN** voice enabled and a page opened over plain HTTP from another machine
- **WHEN** the user looks at the microphone button
- **THEN** it is unavailable and says the microphone needs HTTPS

#### Scenario: ThePermissionIsRefused
- **WHEN** the user refuses the browser's microphone permission
- **THEN** the composer says the permission was refused, and the draft stays editable

#### Scenario: VoiceIsOffByDefault
- **GIVEN** a configuration that does not name `voice`
- **WHEN** the interface opens
- **THEN** no microphone button is shown and `POST /transcribe` is refused

### Requirement: TranscribeWhereTheOperatorChose

The server SHALL transcribe with a model file on its own machine, unless the operator names a speech server in
`voice.server`. A recording MUST NOT be written to disk or logged by pi-outpost, and MUST NOT be sent to any host other
than the one named there. The route SHALL apply the same host, origin and token checks as `POST /files/upload`, and
SHALL refuse a recording longer than `voice.maxSeconds`, wherever the transcription is made.

#### Scenario: ARequestWithoutTheToken
- **GIVEN** a server with a token
- **WHEN** a recording is posted without it
- **THEN** the answer is 401 and nothing is transcribed

#### Scenario: AForeignOrigin
- **WHEN** a page from an origin that is not allowed posts a recording
- **THEN** the answer is 403 and nothing is transcribed

#### Scenario: ARecordingTooLong
- **WHEN** a recording longer than `voice.maxSeconds` is posted
- **THEN** the answer is 413, without the whole recording having been held in memory

#### Scenario: TheRecordingLeavesNoFile
- **WHEN** a recording is transcribed
- **THEN** no file holding it exists on the server, during or after

#### Scenario: WithoutASpeechServerNothingLeaves
- **GIVEN** voice enabled and no `voice.server`
- **WHEN** a recording is transcribed
- **THEN** no request is made to another host

#### Scenario: ARedirectIsNotFollowed
- **WHEN** the speech server answers with a redirect to another host
- **THEN** that host receives nothing, and the user is told the transcription failed

### Requirement: KeepTheServerSafeFromTheEngine

Transcription SHALL run in a process separate from the server, one recording at a time, others waiting their turn.
The process SHALL end after a period without use. Its failure SHALL be reported to the person dictating and MUST NOT
end the server or any session.

#### Scenario: TheEngineCrashes
- **GIVEN** a transcription in progress
- **WHEN** its process dies
- **THEN** the user is told it failed, sessions continue, and the next recording is transcribed

#### Scenario: ACancelledTranscriptionStops
- **WHEN** the user cancels, or their browser disconnects, during a transcription
- **THEN** the computation stops and the next recording in the queue starts

#### Scenario: TwoPeopleDictateAtOnce
- **WHEN** two recordings arrive together
- **THEN** each person receives the transcript of their own recording

### Requirement: InstallVoiceDeliberately

pi-outpost MUST NOT carry the speech engine nor download the engine or a model by itself. `pi-outpost voice install`
SHALL say the total size and ask before downloading, and SHALL install both in a folder that updating pi-outpost
leaves alone. A model it installs SHALL be kept only if its SHA-256 matches. `pi-outpost voice remove` SHALL delete
what it installed and nothing else.

#### Scenario: InstallingPiOutpostBringsNoEngine
- **WHEN** pi-outpost is installed and voice is not
- **THEN** no speech engine or model is on the machine

#### Scenario: ADamagedDownload
- **WHEN** the downloaded model does not match its SHA-256
- **THEN** the command fails, says so, and leaves no model file

#### Scenario: RemovingVoice
- **WHEN** the user runs `pi-outpost voice remove`
- **THEN** the engine and the model it installed are gone, and a model elsewhere named by `voice.model` is untouched

#### Scenario: TheModelIsMissing
- **GIVEN** voice enabled and no model file
- **WHEN** the server starts
- **THEN** it starts, says which file is missing and how to install it, and the button is unavailable with that reason

#### Scenario: AnotherEngineVersionIsNeeded
- **GIVEN** an engine installed by an earlier pi-outpost that this one does not accept
- **WHEN** the interface opens
- **THEN** the button is unavailable and says to run `pi-outpost voice install` again

### Requirement: InstallAModelDownloadedByHand

`pi-outpost voice install --model-file <path>` SHALL install the recommended model from a local file, with the same
SHA-256 check and without contacting Hugging Face. The engine SHALL come from the registry npm is configured with.
When a model download fails, the command SHALL print the Hugging Face link, the SHA-256 with how to compare it, the
command to run with the downloaded file, and how to enable voice.

#### Scenario: AModelFileIsBrought
- **GIVEN** the recommended model downloaded by hand
- **WHEN** the user runs `voice install --model-file` with it
- **THEN** it is installed, no request is made to Hugging Face, and the original file is left in place

#### Scenario: TheWrongFileIsBrought
- **WHEN** the file given to `--model-file` does not match the SHA-256
- **THEN** the command refuses it, showing the expected and the actual SHA-256, and installs nothing

#### Scenario: TheDownloadFails
- **WHEN** Hugging Face cannot be reached
- **THEN** the command fails and prints the link, the SHA-256, the `--model-file` command and the setting that enables voice

#### Scenario: AMachineWithoutInternet
- **GIVEN** the engine and the model installed
- **WHEN** a recording is transcribed on a machine with no network
- **THEN** the transcript is returned

### Requirement: UseAModelWhereItIs

With `--in-place`, `voice install --model-file <path>` SHALL check the file and use it where it is, without a copy, and
SHALL print the setting that names it. pi-outpost MUST NOT move, change or delete that file.

#### Scenario: TheModelStaysWhereItIs
- **GIVEN** the recommended model on another disk
- **WHEN** the user runs `voice install --model-file` with it and `--in-place`
- **THEN** only the engine is added to pi-outpost's folder, the setting printed makes dictation ready with that file, and `voice remove` leaves it

### Requirement: TranscribeOnASpeechServer

With `voice.server.url` and `voice.server.model` set, the server SHALL send each recording as a WAV file to
`<url>/audio/transcriptions`, with that model's name and `voice.language` when set, and SHALL return the text answered.
It MUST NOT depend on a particular model or need the local engine. Settings that cannot work SHALL be refused at
startup, naming the key at fault.

#### Scenario: TheSpeechServerTranscribes
- **GIVEN** a speech server and no engine installed
- **WHEN** the user dictates a sentence
- **THEN** the speech server receives a playable WAV of it with the model and language configured, and its text is inserted at the cursor

#### Scenario: AnotherModelIsServed
- **WHEN** the operator changes only `voice.server.model` and restarts
- **THEN** the next recording is sent with the new name

#### Scenario: TheExecutableDictatesThroughTheServer
- **GIVEN** the standalone executable and a speech server
- **WHEN** the interface opens
- **THEN** the microphone button is available

#### Scenario: SettingsThatContradictEachOther
- **WHEN** the configuration sets both `voice.model` and `voice.server`, or a server without a URL or a model
- **THEN** pi-outpost refuses to start and names the key at fault

### Requirement: KeepTheSpeechServerKeySecret

The key SHALL be read from `PI_OUTPOST_VOICE_API_KEY` and sent to the speech server only. It MUST NOT be accepted in the
configuration file, and MUST NOT appear in the interface, a log or an error message.

#### Scenario: TheKeyGoesToTheSpeechServerOnly
- **GIVEN** a key and a speech server that refuses it, repeating it in its answer
- **WHEN** a recording is sent
- **THEN** the request carries the key, and neither the browser's messages nor the server's output contain it

#### Scenario: AServerWithoutAKey
- **GIVEN** no key
- **WHEN** a recording is sent
- **THEN** the request has no `Authorization` header

### Requirement: SayWhereTheRecordingGoes

With a speech server, the microphone button SHALL name the host that receives the recording before the user records.

#### Scenario: TheHostIsNamed
- **GIVEN** a speech server
- **WHEN** the user looks at the microphone button
- **THEN** its description names the host, without the path or the key

### Requirement: SurviveTheSpeechServersFailures

A speech server that is unreachable, refuses, or answers anything but a text SHALL be reported to the person dictating
with a cause they can act on. The draft SHALL stay unchanged, and pi-outpost MUST NOT turn to the local engine.

#### Scenario: TheSpeechServerIsUnreachable
- **WHEN** the speech server cannot be reached
- **THEN** the user is told which host did not answer, the draft is unchanged, and the next recording is tried again

#### Scenario: TheKeyOrTheModelIsRefused
- **WHEN** the speech server answers 401, 403 or 404
- **THEN** the message tells a refused key from an unknown model or route

#### Scenario: AnInternalCertificate
- **WHEN** the speech server's certificate cannot be verified
- **THEN** the message names `NODE_EXTRA_CA_CERTS`

#### Scenario: AnAnswerThatIsNoTranscript
- **WHEN** the speech server answers 200 with a page, or with more than a transcript can weigh
- **THEN** nothing is inserted and the user is told the answer was not a transcript

#### Scenario: TheSpeechServerNeverAnswers
- **WHEN** the speech server accepts the recording and stays silent
- **THEN** the request is given up after its time limit and the user is told

#### Scenario: ACancelReachesTheSpeechServer
- **WHEN** the user cancels during a transcription
- **THEN** the request to the speech server is closed and nothing is inserted

### Requirement: SetDictationFromTheCommandLine

`pi-outpost voice enable` and `voice disable` SHALL set `voice.enabled` in the configuration file the server would read,
name that file, and say that a restart is needed. They MUST change nothing else in it, and MUST NOT leave a file the
server could not read.

#### Scenario: DictationIsTurnedOnAndOff
- **GIVEN** a configuration without dictation and nothing installed
- **WHEN** the user runs `voice enable`, then `voice disable`
- **THEN** each writes its value and names the file, and the first says what is still missing

#### Scenario: NothingElseInTheFileChanges
- **WHEN** one of these commands writes the file
- **THEN** every other setting, the layout and the permissions of the file are kept

#### Scenario: AnotherConfigurationIsNamed
- **WHEN** the user adds `--profile` or `--config`
- **THEN** that file is changed and no other

#### Scenario: NoConfigurationFile
- **WHEN** there is no configuration file
- **THEN** the command fails, names the command that writes one, and creates nothing

### Requirement: NameASpeechServerFromTheCommandLine

`pi-outpost voice server <url> --model <name>` SHALL ask the server for its models, then set `voice.server`, turn
dictation on, and remove `voice.model`. The key MUST be neither written nor printed.

#### Scenario: ASpeechServerIsNamed
- **GIVEN** a key and a server offering the model
- **WHEN** the user runs the command
- **THEN** the list is asked for with the key, and the file names the server and its model without the key

#### Scenario: AModelTheServerDoesNotHave
- **WHEN** the server's list does not hold the model
- **THEN** the command fails, shows the names offered, and leaves the file unchanged

#### Scenario: TheModelIsNotGiven
- **WHEN** `--model` is left out
- **THEN** the command fails, shows the names offered, and leaves the file unchanged

#### Scenario: TheServerCannotBeAsked
- **WHEN** the server is unreachable, refuses, or gives no list
- **THEN** the settings are written, and the command says they were not checked and why

### Requirement: OfferDictationOnceInstalled

`voice install` SHALL end by asking whether to turn dictation on, naming the file it would change. It MUST NOT change
it unasked, except with `--yes`.

#### Scenario: TheInstallerOffersToTurnItOn
- **GIVEN** a model used with `--in-place` and a configuration naming a speech server
- **WHEN** the installation succeeds and the user agrees
- **THEN** dictation is on with that model, and the question had said the speech server would be replaced

#### Scenario: TheInstallerIsDeclined
- **WHEN** the user declines, or nobody is there to answer
- **THEN** the file is unchanged and the setting to write is printed
