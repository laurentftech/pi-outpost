# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| JavaRunsWhatJavacCompiles | covered | `server/test/bench.test.ts`: the JDK's folder found through `javac`, the hidden tests' `java` taken from it, a recent `java` left alone; and a trial whose agent, a real process, writes down the `PATH` it was given |
| AnUnusableJavaIsSkippedWithItsReason | covered | `server/test/bench.test.ts`: a JDK whose `java` does not start leaves Java absent, with both versions in the reason |
