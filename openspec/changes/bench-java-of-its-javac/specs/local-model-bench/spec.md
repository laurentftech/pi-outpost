## ADDED Requirements

### Requirement: TheJavaThatRunsGoesWithTheOneThatCompiles

When the `java` first on the `PATH` is older than `javac`, the benchmark SHALL put the folder of that `javac`'s own JDK first on the `PATH` of the agent, SHALL run the hidden tests with that JDK's `java`, and SHALL say so. It SHALL change nothing on the machine, nor anything when `java` is as recent. Where no `java` can run what `javac` compiles, the tasks that need Java SHALL be skipped with a reason naming both versions.

#### Scenario: JavaRunsWhatJavacCompiles
- **GIVEN** a `PATH` with the `java` of Java 8 first, and the `javac` of a JDK 27
- **WHEN** a Java task is run
- **THEN** the agent finds the JDK's `java` first, and the hidden tests run with it; with a `java` as recent as `javac`, the `PATH` is left as it is

#### Scenario: AnUnusableJavaIsSkippedWithItsReason
- **GIVEN** the same `PATH`, and a JDK whose own `java` does not start
- **WHEN** toolchains are detected
- **THEN** Java is absent, and the reason names both versions
