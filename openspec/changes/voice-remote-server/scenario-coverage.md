The speech server of these tests is `server/test/speechServerFixture.mjs`. A real vLLM with whisper-small was tried by hand (`design.md`); Voxtral
was not, that is task 9.

| Scenario | Status | Evidence |
| --- | --- | --- |
| ARequestWithoutTheToken | covered | `server/test/voiceServer.test.mjs`: 401 and the speech server received nothing. `server/test/voiceTranscribe.test.mjs`: the same with the local engine |
| AForeignOrigin | covered | `server/test/voiceServer.test.mjs`: 403 and the speech server received nothing. `server/test/voiceTranscribe.test.mjs`: the same with the local engine |
| ARecordingTooLong | covered | `server/test/voiceServer.test.mjs`: 413 and the speech server received nothing. `server/test/voiceTranscribe.test.mjs`: refused on the declared length, and in the middle of an undeclared one, by the same code before either engine is chosen |
| TheRecordingLeavesNoFile | covered | `server/test/voiceServer.test.mjs`: every file of the workspace, agent and configuration folders searched while the speech server holds the recording and after; the text is not in the server's output. `server/test/voiceTranscribe.test.mjs`: the same with the local engine |
| WithoutASpeechServerNothingLeaves | covered | `server/test/voiceServer.test.mjs`: every connection of the real server process logged; none added by a recording although a key is set, and the same watch does log one with a speech server |
| ARedirectIsNotFollowed | covered | `server/test/voiceServer.test.mjs`: 302, 307 and 308 to a second server, which received no request; the message says so |
| TheSpeechServerTranscribes | covered | `server/test/voiceServer.test.mjs`: nothing installed; the WAV header field by field, its samples equal to those posted, model, language, route, text returned. `e2e/voice-dictation.spec.ts`: Chromium's recording reaches it loud and at 16 kHz, and its text is in the draft |
| AnotherModelIsServed | covered | `server/test/voiceServer.test.mjs`: a server configured with another name; that name is what the speech server received |
| TheExecutableDictatesThroughTheServer | covered | `server/test/voiceServer.test.mjs`: the status the interface and the route both follow, asked as the executable asks it: available with a speech server, absent without. A real Windows executable was also built and run by hand: it answered a recording through a speech server, and 404 without one |
| SettingsThatContradictEachOther | covered | `server/test/voiceServer.test.mjs`: each wrong setting refused with its key named, and the real server process exits with that message |
| TheKeyGoesToTheSpeechServerOnly | covered | `server/test/voiceServer.test.mjs`: five statuses whose body repeats the key; it is in the request, in no message and not in the server's output. `e2e/voice-dictation.spec.ts`: in no WebSocket frame nor in the page |
| AServerWithoutAKey | covered | `server/test/voiceServer.test.mjs`: an empty variable; no `Authorization` header |
| TheHostIsNamed | covered | `server/test/voiceServer.test.mjs`: the host alone in the hello. `ui/src/components/Dictation.test.tsx`: the button's accessible description before recording. `e2e/voice-dictation.spec.ts`: the same in the running app |
| TheSpeechServerIsUnreachable | covered | `server/test/voiceServer.test.mjs`: the host named, the session open, the next recording answered once it is back. `e2e/voice-dictation.spec.ts`: stopped in the middle and then absent; the draft unchanged |
| TheKeyOrTheModelIsRefused | covered | `server/test/voiceServer.test.mjs`: 401 and 403 name the key's variable; 404 names the model and not the key |
| AnInternalCertificate | covered | `server/test/voiceServer.test.mjs`: a real TLS server with a certificate nobody trusts; the variable is named and nothing is received; with the variable set, it works |
| AnAnswerThatIsNoTranscript | covered | `server/test/voiceServer.test.mjs`: a page, JSON without a text, 300 kB of text, and an answer that never ends, dropped at the limit |
| TheSpeechServerNeverAnswers | covered | `server/test/voiceServer.test.mjs`: silent, then silent in the middle of its answer; given up at a limit of 300 ms and the request closed |
| ACancelReachesTheSpeechServer | covered | `server/test/voiceServer.test.mjs`: the browser's request aborted; the speech server sees its own closed and the next recording is answered. `e2e/voice-dictation.spec.ts`: the same with Discard and with a reload, the draft unchanged |
