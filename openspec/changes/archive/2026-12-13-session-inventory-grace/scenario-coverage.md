# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/session-inventory-grace/` (2 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| ASlowInventoryDoesNotHoldStartup | covered | `server/test/resourceInventoryStartup.test.mjs`, "ASlowInventoryDoesNotHoldStartup: …", unchanged: git is made slow for one skill's repository, the client is greeted while that question is pending, and the inventory listing it arrives afterwards. POSIX runners only (the slow git is a shell script). The start now goes through the shared `inventoryWithinGrace`. |
| ASlowInventoryDoesNotHoldTheSession | covered | `server/test/sessionInventoryGrace.test.mjs`, "ASlowInventoryDoesNotHoldTheSession: …": every inventory is held 8 s (`PI_OUTPOST_TEST_INVENTORY_DELAY_MS`); after the start's inventory has arrived, `new_session` is answered with a new `session_replaced` in under 4 s, an `agent_resource_inventory` follows at least 8 s after the ask, and the server log has `[pi] resource inventory took …s for … repositories`. It runs on every platform. With the old unbounded wait restored, it fails (checked). |
