## ADDED Requirements

### Requirement: BenchStopsWhenRefused

A refusal by the server — the key, the credit, the rights, a model it does not have, or no server at all — SHALL NOT
count as a result of the model. A server that answers busy or failing SHALL still count, as part of the deployment.

#### Scenario: ARefusalIsNotAFailure
- **GIVEN** a run whose server starts refusing, with 402, in the middle of a trial
- **WHEN** that trial ends
- **THEN** nothing is recorded for it, no other trial starts, the command says which trial was refused and why, and exits 1; run again once the server serves, it resumes at that trial
