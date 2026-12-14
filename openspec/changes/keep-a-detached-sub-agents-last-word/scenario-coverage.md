# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| ADetachedSubAgentsLastWordIsKept | covered | `server/test/subAgentsWire.test.mjs`: a real server, a sub-agent whose process exits the moment its prompt returns; the status told and the conversation read back. On Windows it failed every time before the change, with `stopped` |
