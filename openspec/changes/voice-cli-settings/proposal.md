# Set dictation up without editing JSON

Follows `voice-dictation` and `voice-remote-server`, to be archived first.

## Why

`voice install` ends by telling the user to edit a JSON file, whose place they must know. A speech server can only be
named by hand. pi-outpost already writes that file for `config --confine` and for Settings.

## What Changes

- `pi-outpost voice enable` and `voice disable` turn dictation on and off.
- `pi-outpost voice server <url> --model <name>` names a speech server, after checking that it offers the model.
- `voice install` ends by asking whether to turn dictation on, with the model it was given by `--in-place`.

Editing the file by hand still works. A restart is still needed.

## Impact

- New: `server/src/voiceCommand.ts`. Changed: `cli.ts`, `index.ts`, `voiceInstall.ts`, `voiceServer.ts`, and
  `confineCommand.ts`, whose way of replacing the file is now shared.
- Docs: `docs/configuration.md`, `docs/command-line.md`.
