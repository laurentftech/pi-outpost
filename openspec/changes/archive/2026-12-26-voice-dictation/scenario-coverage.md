The engine of these tests is `server/test/voiceFixture.mjs`, loaded by the server's real worker process. The real one was run by hand: see `design.md`, Measurements.

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheTranscriptJoinsTheDraft | covered | `e2e/voice-dictation.spec.ts`: a recording made by Chromium in the running app; the field reads "before … after" around the engine's answer, whose sample count is the time recorded at 16 kHz, and no message is in the conversation. `ui/src/components/Dictation.test.tsx`: exact text and cursor, `onSend` never called |
| ADiscardedRecordingLeavesNothing | covered | `e2e/voice-dictation.spec.ts` and `ui/src/components/Dictation.test.tsx`: draft unchanged, the engine's count of recordings unchanged, no microphone track live |
| AProjectSwitchKeepsTheTextWithItsProject | covered | `e2e/voice-dictation.spec.ts`: the request is held, the project switched in the interface, the request released: the second draft is unchanged; switching while recording closes the microphone and the first draft comes back. `ui/src/components/Dictation.test.tsx`: request aborted, late answer ignored |
| SilenceInsertsNothing | covered | `e2e/voice-dictation.spec.ts`: a silent microphone; the engine is not asked, the field is empty, "No speech was heard." shown. `ui/src/components/Dictation.test.tsx`: same, with a faint noise |
| APageWithoutASecureContext | covered | `e2e/voice-dictation.spec.ts`: the app opened over HTTP under a name that is not loopback (`isSecureContext` false); button `aria-disabled`, and a press says HTTPS is needed |
| ThePermissionIsRefused | covered | `e2e/voice-dictation.spec.ts`: Chromium refuses the microphone; the refusal is said and the field takes text |
| VoiceIsOffByDefault | covered | `server/test/voiceTranscribe.test.mjs`: engine and model in place, no `voice` key: nothing in the hello and 404 on the route. `ui/src/components/Dictation.test.tsx`: no button |
| ARequestWithoutTheToken | covered | `server/test/voiceTranscribe.test.mjs`: 401 with no token and with a wrong one, the engine's log unchanged |
| AForeignOrigin | covered | `server/test/voiceTranscribe.test.mjs`: 403, the engine's log unchanged |
| ARecordingTooLong | covered | `server/test/voiceTranscribe.test.mjs`: over a raw socket, 413 on the declared length before any body, and 413 for a chunked body whose end is never sent |
| TheRecordingLeavesNoFile | covered | `server/test/voiceTranscribe.test.mjs`: every file of the workspace, agent and configuration folders searched for the samples while the engine works and after; the transcript is not in the server's output |
| TheEngineCrashes | covered | `server/test/voiceTranscribe.test.mjs`: the engine kills its own process; 500 saying so, the socket stays open, the next recording is answered |
| ACancelledTranscriptionStops | covered | `server/test/voiceTranscribe.test.mjs`: an engine that never returns; the client leaves, its process no longer exists, and the recording queued behind is answered |
| TwoPeopleDictateAtOnce | covered | `server/test/voiceTranscribe.test.mjs`: three recordings at once; each answer holds its own value, and the engine's log shows no overlap |
| InstallingPiOutpostBringsNoEngine | covered | `server/test/voiceInstall.test.ts`: the engine is in no entry of `package-lock.json` nor in the manifests of the published package and server |
| ADamagedDownload | covered | `server/test/voiceInstall.test.ts`: a model server answering other bytes; refused, `models/` empty, npm not run |
| RemovingVoice | covered | `server/test/voiceInstall.test.ts`: engine and model gone, a model elsewhere and a stranger's file in the same folder untouched |
| TheModelIsMissing | covered | `server/test/voiceTranscribe.test.mjs`: the server starts; the file and the command are in its output and in the button's reason; 503 on the route |
| AnotherEngineVersionIsNeeded | covered | `server/test/voiceTranscribe.test.mjs`: an engine of another version; the reason names it and says to run the installation again. `ui/src/components/Dictation.test.tsx`: the reason is shown on a press |
| AModelFileIsBrought | covered | `server/test/voiceInstall.test.ts`: the only request made is npm's; the model is in place and the original unchanged |
| TheModelStaysWhereItIs | covered | `server/test/voiceInstall.test.ts`: a wrong file refused with nothing installed; then only `engine` in the folder, the engine's log beside the user's file, the printed setting loaded by the real configuration reader and ready, the file intact after removal |
| TheWrongFileIsBrought | covered | `server/test/voiceInstall.test.ts`: refused with both hashes, no request, no engine, no model |
| TheDownloadFails | covered | `server/test/voiceInstall.test.ts`: a closed port; the error holds the link, the hash, the `--model-file` command and the setting, with the hash command of each system |
| AMachineWithoutInternet | covered | `server/test/voiceInstall.test.ts`: the real worker process with every connection, lookup and fetch refused and logged; the text is returned and the log is empty. The engine is the fixture's |
