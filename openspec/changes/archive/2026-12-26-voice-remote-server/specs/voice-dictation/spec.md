# voice-dictation Specification

## RENAMED Requirements

- FROM: `### Requirement: TranscribeOnTheServerItself`
- TO: `### Requirement: TranscribeWhereTheOperatorChose`

## MODIFIED Requirements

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

## ADDED Requirements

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
