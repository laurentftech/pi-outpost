# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheMachinesClassPathIsLeftOut | covered | `server/test/bench.test.ts`: with `CLASSPATH` set, a program is run without it and with the rest, on every platform; and the Java task's reference solution passes with the real JDK, where there is one. It failed before, as reported |
