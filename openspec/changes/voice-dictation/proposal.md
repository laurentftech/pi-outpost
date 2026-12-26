# Dictate a prompt from the browser

## Why

A prompt can only be typed. Long engineering requests are faster to say, and on a phone typing is the main obstacle.
The `@earendil-works/pi-voice` extension does not fill the gap: it records on the machine running pi, not the one
holding the browser, and its model picker and settings need pi's terminal (`ctx.ui.custom()`).

## What Changes

- A microphone button in the composer. The browser records, the server transcribes on its own machine, and the text
  is inserted at the cursor. Nothing is sent to the agent until the user sends it.
- `POST /transcribe`: authenticated like `/files/upload`, bounded in length and rate, never written to disk.
- A `voice` section in the configuration, off by default, naming the model file and the language.
- `pi-outpost voice install`: says the total size, then installs the speech engine and the recommended model in a
  folder of their own. Who does not use voice downloads nothing. `pi-outpost voice remove` deletes both.
- `pi-outpost voice install --model-file <path>`: takes the model the user downloaded from Hugging Face, for a machine
  that cannot reach it. The engine comes from the registry npm is configured with, as any package.

Not in this change: live text while speaking, voice commands ("send", "stop"), spoken answers, dictation in other
fields, and the standalone executable, where the button is absent.

## Impact

- New: transcription process and route in `server/src`, recorder in `ui/src`.
- Changed: `server/src/config.ts`, `shared/src/protocol.ts` (one optional field), `ui/src/components/Composer.tsx`, CLI.
- No new dependency of pi-outpost. `transcribe-cpp` (MIT; 54 MB unpacked on Windows, 64 MB on Linux) is installed on
  demand, from a lockfile of its own shipped with pi-outpost.
- Docs: `docs/configuration.md`, `docs/command-line.md`, `docs/integrations.md` (iframe permission), `docs/docker.md`.
