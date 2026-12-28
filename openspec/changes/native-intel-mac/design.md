# Design

## Context

A job whose runner label is retired queues for 24 hours. `continue-on-error` does not help: the jobs that need it wait all
the same.

## Decisions

**Two jobs of their own.** `native-intel` runs the very steps of `native`; `publish-intel` needs it and the finished release.
No other job needs either. Its artifacts have another prefix, so that the jobs collecting files by pattern leave them alone.

**An exception to "a missing archive is a failed release".** It holds for this system only, and is not silent: the run is
not green, and the release notes name the archive only once it is attached.

**Seatbelt alone.** Microsoft publishes MXC's library for Apple silicon only. `"auto"` already picks Seatbelt on every Mac.

## Risks

- The label `macos-26-intel` will go: `docs/development.md` says what to remove then.
