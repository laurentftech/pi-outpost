# Tasks

- [x] 1 Configuration: `voice.server.url` and `voice.server.model`, with their refusals; the key from `PI_OUTPOST_VOICE_API_KEY`
- [x] 2 Request module: WAV header, form, redirects refused, time limit, cancel, bounded answer, eight at a time
- [x] 3 `/transcribe`, startup check and snapshot follow `voice.server`, in the standalone executable too
- [x] 4 Messages for an unreachable host, a refused key, an unknown model, a certificate, an answer that is no transcript; none holds the key
- [x] 5 The host's name on the microphone button
- [x] 6 Documentation: configuration (with vLLM as the example), Docker
- [x] 7 Playwright in the running app against a fake speech server, then the pass that tries to break it
- [x] 8 `scenario-coverage.md`, `npm run check:scenarios`, strict OpenSpec validation
- [ ] 9 Still open when archived. By the user, on the company's server: a dictation, a dictated question, product names with and without `prompt`
