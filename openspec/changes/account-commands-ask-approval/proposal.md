## Why

`pi-outpost login` on a terminal and `pi-outpost logout` load extensions, as one may bring a provider. They loaded those of the project they were run in too, whether or not the user had allowed them: in a cloned repository, its code ran with the user's rights as they signed in.

## What Changes

- These commands load the project's extensions only once the user has allowed them, as the server does, and say which were left out.

## Capabilities

### Modified Capabilities

- `project-extension-approval`: holds for the account commands.

## Impact

`server/src/index.ts`; `docs/sandboxing.md`.
