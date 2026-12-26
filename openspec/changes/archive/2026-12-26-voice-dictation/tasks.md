# Tasks

- [x] 1 Try parakeet-ultra on a human voice: kept as the default (`design.md`, Measurements)
- [x] 2 Configuration: `voice.enabled`, `voice.model`, `voice.language`, `voice.maxSeconds`, with their refusals
- [x] 3 Transcription process: load on first use, one recording at a time, end on cancel, on crash and when idle
- [x] 4 `POST /transcribe`: same host, origin and token checks as `/files/upload`; length and rate limits
- [x] 5 `pi-outpost voice install`: size said first, engine by `npm ci` from its own lockfile, model from Hugging Face, SHA-256 checked, no partial file left
- [x] 5a `--model-file`, and the steps for a file brought by hand printed when the download fails
- [x] 5c `--in-place`: the model used where the user keeps it, without a copy
- [x] 5b `pi-outpost voice remove`; an engine of another version reported by the button
- [x] 6 Browser recorder: 16 kHz mono PCM, silence detected, microphone released at every exit
- [x] 7 Composer button and its states, desktop and phone; insertion at the cursor
- [x] 8 Documentation: configuration, command line, the model downloaded by hand, iframe permission, Docker
- [x] 9 Playwright in the running app with a fake microphone, then the pass that tries to break it
- [x] 10 `scenario-coverage.md`, `npm run check:scenarios`, strict OpenSpec validation
- [ ] 11 Try it in the Docker image (no Docker on the machine this was written on). Still open when archived
