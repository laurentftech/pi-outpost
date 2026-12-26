# voice-dictation Specification

## ADDED Requirements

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

### Requirement: TranscribeOnTheServerItself

The server SHALL transcribe with a model file on its own machine. A recording MUST NOT be written to disk, logged, or
sent to another host. The route SHALL apply the same host, origin and token checks as `POST /files/upload`, and SHALL
refuse a recording longer than `voice.maxSeconds`.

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
