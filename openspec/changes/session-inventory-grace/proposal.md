## Why

On a work machine, **+ new** logged "new session took 3.6s", and then the page stayed blank for minutes, a different time on each attempt. A switch to a 37-message conversation did the same, in about three minutes.

The session's snapshot is sent only after the project's resource inventory has been rebuilt. That inventory asks git about every repository a skill or extension comes from. Where each git start is slow, an antivirus inspecting `git.exe` for instance, it takes as long as all those questions together. A project start already bounds this wait to one second (`AResourceInventoryDoesNotHoldStartup`); a session replacement did not.

## What Changes

- A session replacement waits for the inventory for the same one-second grace as a start. An inventory that lands later is sent on its own, as the `agent_resource_inventory` message the page already handles. An update of a repository still waits for its own refresh, which the updater awaits.
- An inventory slower than two seconds is logged with its duration and its number of repositories.

## Capabilities

### Modified Capabilities

- `agent-resource-management`: `AResourceInventoryDoesNotHoldStartup` covers a session replacement and the slow-inventory log.

## Impact

`server/src/index.ts`; `docs/how-to.md`. The resources panel may show the previous inventory for a moment after a session change, until the new one lands.
