## ADDED Requirements

### Requirement: A change that failed is not shown as made
When a call whose presentation is drawn from its arguments ends in an error, the open card SHALL show the output that says why before the change, and SHALL introduce the change as what the call asked for.

#### Scenario: ARefusedChangeGivesItsReason
- **GIVEN** a `write` or an `edit` refused by the sandbox, and no rendering of it by pi or an extension
- **WHEN** its card is shown
- **THEN** the reason is the first thing in it, without anything to open
- **AND** the change follows, said to be what the call asked for
