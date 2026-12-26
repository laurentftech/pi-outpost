# Design

## What is known of the server (2026-12-26)

From vLLM's documentation of its development version, not tried on a server:

- `POST /v1/audio/transcriptions` takes `file`, `model`, and optionally `language`, `prompt`, `response_format`.
- `Voxtral-Mini-3B-2507` and `Voxtral-Small-24B-2507` are listed for it. The company serves Voxtral Small 24B.
- WAV is accepted. By default a file is refused beyond 25 MB or 600 s. Our ceiling, 600 s, makes 19.2 MB.

Not known: the speed and faithfulness of the company's server, whether it needs a key, whether its certificate comes
from an internal authority. The user tries it once this is implemented.

A real vLLM, the same day: 0.36.0, its CPU build in WSL (Intel i5-7500, AVX2, `float32`), serving whisper-small with a key.

- 12 s of a human voice played as Chromium's microphone came back in the composer 11.8 s after "stop", text right but for
  the product names. The figure is that of an old processor, not of vLLM on a graphics card.
- A wrong key gave 401, an unknown model 404 with the names it has, and the messages shown were the right ones.
- With a list of terms in `prompt`, the one name misheard in this extract stayed wrong. One try, with Whisper, not Voxtral.

Voxtral itself was not tried: Small 24B needs about 55 GB of graphics memory.

## Decisions

### 1. The browser still talks to pi-outpost only

The recording goes through `POST /transcribe`, with its checks and limits. The key never reaches the browser, and the
speech server needs no CORS setting. The cost is one more hop on the network.

### 2. `voice.server`, an object of its own

`voice.model` already names a local file. Reusing it for a remote model's name would give one key two meanings.
Setting both is refused, so that nobody wonders which one is used.

```json
{ "voice": { "enabled": true, "server": { "url": "https://ai.example.com/v1", "model": "voxtral-small-24B" } } }
```

`url` is the base ending in `/v1`, as for a model endpoint. `http` is accepted, since servers inside a network often
have nothing else; the documentation says the voice then travels unencrypted. A user or password in the URL is refused.

### 3. The key in an environment variable

As with `PI_OUTPOST_TOKEN`, a secret stays out of a file that gets copied. The key of a provider declared in
`models.json` could be reused, but it may be a command or a reference that only pi resolves, and the speech server is
not always the chat server.

### 4. A WAV file made of a 44-byte header and the samples

The browser already sends 16-bit mono at 16 kHz. No conversion, no ffmpeg, no dependency.

### 5. Redirects are refused

A redirect would carry the recording to a host nobody configured.

### 6. No check of the server at startup

It may be restarting while pi-outpost starts, and a button disabled for that would stay so. The button is available as
soon as the settings are valid, and a failure is said when it happens.

### 7. Recordings are sent as they come, eight at most at a time

One at a time protects the memory of a machine running the engine. A speech server has a queue of its own. Beyond
eight, the answer is the existing "busy". A request without an answer after two minutes is given up.

### 8. The local engine stays the default

It needs nobody's server and works without a network. When the speech server fails there is no silent change of engine:
the user would not know where the recording went, nor why the text is worse.

## Risks

- **Invented text.** Some speech models write a sentence for silence. The browser already stops silent recordings.
- **An instructable model may answer instead of transcribing.** Not expected on this route. The user's trial must
  include a dictated question ("quelle heure est-il ?").
- **A configuration found in a cloned folder** could name another server, which would receive the voice and the key.
  Naming the host on the button makes it visible. It does not prevent it.
- **The agent** can read the server's environment where its commands are not confined, as with any provider's key.
- **The Docker recipe** keeps no key in the service's environment, so a speech server that needs one does not fit it. A
  Compose secret read by the recipe's entrypoint would, in a change of its own if someone needs it.
