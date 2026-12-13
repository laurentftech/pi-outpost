## ADDED Requirements

### Requirement: Sub-agents of another process are followed alike
A sub-agent that an extension runs in a process of its own SHALL be shown, and its conversation read live, as one that runs in the server. One whose process ends while it works SHALL be told as stopped. A sub-agent that names no parent SHALL be listed in the project's main conversation.

#### Scenario: ADetachedSubAgentIsFollowed
- **GIVEN** an extension that starts a sub-agent in a process of its own
- **WHEN** it calls a tool, writes its reply and finishes
- **THEN** the clients of its conversation are told its name, task, calls and end, and a client that opened it reads the reply as it is written

#### Scenario: ADetachedSubAgentsDeathIsTold
- **GIVEN** a sub-agent at work in a process of its own
- **WHEN** that process is killed
- **THEN** the sub-agent is told as stopped

### Requirement: Widgets written for programs are not shown
A widget whose first line is a name ending in `_JSON:` followed by data SHALL NOT be shown.

#### Scenario: AWidgetForProgramsIsNotShown
- **GIVEN** an extension that publishes its state as `PI_SUBAGENT_ASYNC_JSON:` and JSON
- **WHEN** the client shows the extensions' widgets
- **THEN** that one is left out, and the others are shown
