# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/refused-changes-say-why/` (1 scenario).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ARefusedChangeGivesItsReason | covered | `ui/src/components/ToolCard.test.tsx`: `write` and `edit`, from running to refused, the order of reason, introduction and change; a call that succeeded is unchanged |
