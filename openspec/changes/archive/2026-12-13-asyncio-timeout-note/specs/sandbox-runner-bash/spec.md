# Spec Delta

## ADDED Requirements

### Requirement: ATimedOutPythonCommandNamesAsyncio

Under MXC's process container on Windows, with `sandbox.allowedHosts` set or `sandbox.hostLoopback`
false, the output of a command that may run Python and is stopped by its time limit SHALL say that
asyncio may be why, which setting is the cause, and how to check. It SHALL NOT say that asyncio is the
cause. No other command's output SHALL say any of this.

#### Scenario: ATimedOutPythonCommandNamesAsyncio
- **GIVEN** that sandbox, its loopback closed by either setting
- **WHEN** a command that may run Python reaches its time limit, its own or the default one
- **THEN** its output says once that asyncio may be why, names the setting, and gives a command to check, before the default limit's own note if there is one

#### Scenario: OtherTimeoutsDoNotNameAsyncio
- **GIVEN** a command that does not look like Python, or that runs with the loopback open
- **WHEN** it reaches its time limit, or a Python command in that sandbox ends by itself, is stopped by the user, or is never started by MXC
- **THEN** its output says nothing about asyncio

#### Scenario: TheAsyncioCheckTellsTheSandboxApart
- **GIVEN** the agent's PowerShell confined by MXC on a Windows without Microsoft's fix
- **WHEN** it runs the check with `sandbox.allowedHosts: []`, then with the loopback open
- **THEN** it ends within seconds with a traceback naming `socketpair`, then prints `ok`
