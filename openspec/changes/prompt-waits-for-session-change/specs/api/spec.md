# Spec Delta

## MODIFIED Requirements

### Requirement: SessionChangeSerialization

While a session change is in flight (tree navigation, prompt editing, fork, session switch, a
resource reload), the server SHALL hold a prompt until the change finishes, then handle it in the
session the change landed on, and SHALL refuse a further session change with an explicit error. A
prompt run during a navigation would be appended under the old leaf and then have its run's
message state overwritten when the navigation completes.

#### Scenario: PromptDuringNavigation
- **GIVEN** a session switch in flight, its `session_replaced` already sent
- **WHEN** a client sends a prompt on reading that event
- **THEN** the prompt is not refused, and it runs once the switch has finished, in the session switched to

#### Scenario: ConcurrentEdits
- **GIVEN** two clients editing a past prompt at the same time
- **WHEN** the second edit arrives while the first is rewinding
- **THEN** the second is refused with "Session change already in progress"
