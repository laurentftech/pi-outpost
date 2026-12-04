# Spec Delta

## ADDED Requirements

### Requirement: ADialogNamesWhatItWaitsFor

An extension's dialog that says what it waits for (`blockedKind`: a permission, a question, a sign-in) SHALL name it above its title; one that says nothing SHALL show no such label. The answer SHALL reach the extension as before.

#### Scenario: ADialogSaysWhatItWaitsFor
- **GIVEN** an extension asking for a confirmation with `blockedKind: "permission"`
- **WHEN** the dialog is shown and answered
- **THEN** "Permission requested" is shown above its title, and the extension receives the answer
