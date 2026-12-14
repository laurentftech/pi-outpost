## Why

On a machine with `CLASSPATH` set, the Java task failed with `ClassNotFoundException` on a right answer: `java` then looks only where the variable says, not in the folder where the hidden test was just compiled. The agent's confined shell does not get the variable, so the model saw its own tests pass.

## What Changes

- The programs a check runs do not get the machine's `CLASSPATH`.

## Capabilities

### Modified Capabilities

- `local-model-bench`: the environment of the hidden tests.

## Impact

`server/src/bench/toolchains.ts`; `docs/local-model-bench.md`. Failures recorded for this reason are to be removed and run again.
