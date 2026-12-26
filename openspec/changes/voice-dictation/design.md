# Design

## Measurements (2026-12-26)

`transcribe-cpp` 0.4.0, Q8_0 models, Intel i5-7500 (4 cores, 2017), CPU only. Three French texts read by Windows'
Hortense voice. One run each. WER counts "cent vingt" against "120" as errors, so it overstates them.

| Model | Size | 5.0 s | 16.1 s, code terms | 39.1 s, engineering | WER (5 / 16 / 39 s) | Peak memory |
|---|---|---|---|---|---|---|
| parakeet-ultra | 740 MB | 0.6 s | 1.9 s | 5.5 s | 0 / 21 / 8 % | 1.34 GB |
| parakeet-tdt-0.6b-v3 | 740 MB | 0.6 s | 2.1 s | 5.7 s | 0 / 21 / 7 % | 1.35 GB |
| whisper-small | 270 MB | 2.8 s | 3.2 s | 6.8 s | 0 / 23 / 14 % | 0.47 GB |
| canary-180m-flash | 218 MB | 0.4 s | 1.2 s | 3.0 s | 0 / 23 / 24 % | 0.91 GB |

- Linux (Ubuntu 24.04 in WSL 2, same machine): parakeet-v3 4.5 s and whisper-small 8.4 s on the 39 s text.
- Vulkan on a Radeon Pro 560: parakeet-v3 3.7 s instead of 5.7 s, but WER 16 % instead of 7 %. One run, cause not sought.
- canary-180m-flash dropped a whole sentence, the one holding the pressure and temperature values.
- On five seconds of silence whisper-small returned "Sous-titres réalisés par la communauté d'Amara.org". Both parakeets returned nothing.
- Cancelling after 300 ms: parakeet-ultra stopped at 0.4 s, whisper-small at 2.5 s, parakeet-v3 ran to its end.
- Every model misheard some code terms: "useEffect" became "recuse effect". Whisper's vocabulary hint fixed
  "composer.tsx", "useMemo" and "Linux", not "useEffect" or "GitHub". Parakeet takes no hint.
- The Linux library asks for glibc 2.27 at most; `node:26-bookworm-slim` has 2.36.

A human voice, 51.8 s of French about this very change, one speaker, recorded with Windows' recorder (AAC, 48 kHz):

- parakeet-ultra: 6.8 s, 1.39 GB. Every sentence kept, common French right but for two words. One changes the meaning
  ("moteur" became "mode"). Product names fail: "pi-outpost" came out in two spellings, "Hugging Face" wrong once in two.
  Naming the language or not gave the same text.
- whisper-small: 8.0 s. Several sentences garbled, one invented. With a vocabulary list it lost the beginning of the
  text, so the hint is no answer to the names.

The same recording played as Chromium's microphone, through the finished application on Windows: 8.7 s from "stop" to the
text in the composer, model load included, with text as good.

Not measured: the Docker image itself, macOS, other voices.

## Decisions

### 1. Record in the browser, transcribe on the server

The microphone is where the person is. Transcribing in the browser would make every phone download and run the model.
The browser's `SpeechRecognition` is rejected: it may send the voice to a third party, and support is uneven.

### 2. parakeet-ultra by default

It keeps every sentence, stays silent on silence, and is fast enough on an old CPU. v3 measured alike.
Whisper stays usable by naming its file, for a server short of memory. Its invented text is why silence is
stopped in the browser rather than left to the model.

### 3. A process of its own

A crash in native code would take down the server and every session. A separate process also makes cancelling certain
(it is ended, whatever the model does) and gives the memory back when idle. The cost is a reload, 1.2 s measured.
In-process was viable for responsiveness: the event loop never paused more than 57 ms.

### 4. Raw 16 kHz mono PCM, 16-bit, made by the browser's own decoder

It is what the engine takes, so no ffmpeg on the server. Two minutes weigh 3.8 MB. `MediaRecorder` records, and
`decodeAudioData` gives the samples at 16 kHz. An `AudioWorklet` would give them directly, but loads a script of its own,
which the policy of a page embedding the widget may refuse.

### 5. Insert, never send

One code term in several is misheard. The user reads before sending.

### 6. CPU by default

The GPU run was faster but less accurate, on the only card tried.

### 7. Engine and model installed on demand, in a folder of their own

An optional dependency would add 54 to 64 MB to every install for a feature that is off by default, and the model needs
a command anyway. The folder is outside the npm package, so updating pi-outpost does not erase it. When a new version
asks for another engine, the button is unavailable and says to run the command again.

The engine is installed by `npm ci --ignore-scripts` from a lockfile kept in this repository: exact versions and
integrity hashes, and Dependabot can watch it. npm replaces the public registry's host in a lockfile by the
configured registry, so the user's `.npmrc` (address, login, CA, proxy) applies. The engine ran in the trial with
install scripts off.

### 8. The model by plain HTTPS, from Hugging Face only

The address holds a fixed revision. No Hugging Face client: a plain request returned the 740 MB file. No mirror
setting: where Hugging Face is out of reach, the user rarely controls the mirror either, and brings the file instead.

### 9. The same checks for a file brought by hand

`--model-file` compares the SHA-256, then copies the file into the voice folder. When the download fails, the command
prints the steps below, with the Hugging Face link, so the procedure is at hand where it is needed.
A model other than the recommended one is named by `voice.model` instead, without a check.

## Installing a model downloaded by hand

Also in `docs/configuration.md`. The user downloads
[parakeet-ultra-Q8_0.gguf](https://huggingface.co/handy-computer/parakeet-ultra-gguf/resolve/39eeb55181f0d354fd934f06e92fd8d5037fed8e/parakeet-ultra-Q8_0.gguf)
(740 MB) from Hugging Face and brings it to the machine. Then:

1. Compare the SHA-256 with `007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59`:
   `Get-FileHash <file>` on Windows, `sha256sum <file>` on Linux, `shasum -a 256 <file>` on macOS.
2. `pi-outpost voice install --model-file <file>`.
3. Set `voice.enabled` to `true` and restart.

## Risks

- **HTTPS.** Browsers give the microphone only to HTTPS or loopback pages. Elsewhere the button says so.
- **Embedding.** In the widget the permission belongs to the host page's origin; a cross-origin iframe needs `allow="microphone"`.
- **Memory.** 1.4 GB while in use. One recording is transcribed at a time; the process ends when idle.
- **Docker.** The voice folder must be on a volume, or it goes with the container. The recipe's already is
  (`XDG_CONFIG_HOME=/data/config`).
