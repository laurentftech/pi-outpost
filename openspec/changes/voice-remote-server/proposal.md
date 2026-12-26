# Transcribe dictation on a server of the network

Builds on `voice-dictation`, which must be merged and archived first.

## Why

Dictation needs an engine and a model of 800 MB, and 1.4 GB of memory, on every machine running pi-outpost. A company
that already serves a speech model on its network (vLLM with Voxtral Small 24B today, others later) can spare every
machine that, and choose its model in one place.

## What Changes

- `voice.server.url` and `voice.server.model` name an OpenAI-compatible server and the model to ask for. pi-outpost
  posts the recording to `<url>/audio/transcriptions` and inserts the text as it does today.
- The key, where one is needed, comes from the environment variable `PI_OUTPOST_VOICE_API_KEY`.
- With `voice.server` set, nothing is installed on the machine, and the standalone executable has dictation too.
- The microphone button names the host that receives the recording.
- Without `voice.server`, nothing changes: the recording stays on the machine.

Nothing is specific to Voxtral or vLLM: a new model on the same route is a change of `voice.server.model`.

Not in this change:

- The realtime route (`/v1/realtime`), the only one for `Voxtral-Mini-4B-Realtime`. It is another protocol.
- A list of terms to help with product names. vLLM documents a `prompt` field, not whether Voxtral uses it. To be
  decided after a trial on the company's server.
- Falling back from one engine to the other.

## Impact

- Changed: `server/src/config.ts`, the `/transcribe` route and startup check in `server/src/index.ts`,
  `server/src/voiceInstall.ts` (readiness), `shared/src/protocol.ts` (one optional field),
  `ui/src/components/Dictation.tsx`.
- New: one module in `server/src` for the request. No new dependency.
- Docs: `docs/configuration.md`, `docs/docker.md`.
