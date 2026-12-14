# The agent's find works in a trial

## Why

A trial has a fresh agent directory and downloads nothing, so pi found no fd there: the `find` tool failed on
every one of the 106 calls made in a campaign of seven models, while it works in real use. Models then searched through the shell,
once the user's whole home directory.

## What Changes

- Each trial gets the fd and ripgrep this machine's pi already has.
- `bench run` and `bench check` say when one is missing, and which tool will fail.

## Impact

- `server/src/bench/searchTools.ts`, `trial.ts`, `command.ts`, `docs/local-model-bench.md`, `bench/results/2026-12-mistral/README.md`
