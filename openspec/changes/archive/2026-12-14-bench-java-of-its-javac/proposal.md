## Why

On a Windows machine with Java 8 in Program Files and a newer JDK installed by scoop, the benchmark found `java` and `javac`, and the Java task failed whatever the model wrote: what `javac` 27 compiles does not start under Java 8. The model was charged for the machine.

## What Changes

- The `java` that runs is at least as recent as the `javac` that compiles: where the one first on the `PATH` is older, the JDK's own goes first, for the agent and for the hidden tests.
- Where there is none, the task is skipped, and the reason names both versions.

## Capabilities

### Modified Capabilities

- `local-model-bench`: how the Java toolchain is found.

## Impact

`server/src/bench/`; `docs/local-model-bench.md`. Results already recorded on such a machine are not corrected: they are to be removed and run again.
