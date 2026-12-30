## MODIFIED Requirements

### Requirement: TheHostLoopbackCanBeClosed

`sandbox.hostLoopback` MAY be set to `false`; under MXC on Windows the agent's shell SHALL then run with
the host's loopback closed. On a Windows with Microsoft's fix for microsoft/mxc#1261, a process SHALL still
reach a port it listens on itself; without it, it cannot. The key SHALL have no effect on other runners and
platforms, and SHALL be refused at load when it is not a boolean.

#### Scenario: AClosedLoopbackKeepsHostServicesOut
- **GIVEN** `sandbox.hostLoopback: false`, `bash` confined by MXC on Windows, and a service listening on the host's loopback
- **WHEN** a command connects to that service
- **THEN** the connection does not succeed

#### Scenario: AnUpdatedWindowsRunsAsyncioWithTheLoopbackClosed
- **GIVEN** `sandbox.hostLoopback: false`, `bash` confined by MXC on Windows 11 26H2, build 26300.10253 or a later revision, and Python installed
- **WHEN** a command runs `asyncio.run(asyncio.sleep(0))`
- **THEN** it ends by itself, asyncio having started

#### Scenario: HostLoopbackMustBeABoolean
- **GIVEN** `sandbox.hostLoopback: "yes"`
- **WHEN** the configuration is loaded
- **THEN** it is refused with a reason naming the key
