# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| ComposeConnectedPrompt | covered | `ui/src/components/Composer.test.tsx`: "sends on Enter", "sends from the button too", "sends image data alongside the text", "sends the written path exactly once when the upload settles" — the callback's arguments are asserted. |
| PresentCommandAndFileChoices | covered | `ui/src/components/Composer.test.tsx`: "suggests commands as the name is typed", "shows results for the query actually typed", "ignores results belonging to a superseded query". |
| ApplyPrefill | covered | `ui/src/components/Composer.test.tsx`: "takes the prefilled text", "takes it again when a new prefill arrives with the same text". |
| NothingIsTypedBeforeTheConversationArrives | covered | `e2e/composer-before-hello.spec.ts`: the server's frames are held back with the socket open — disabled, "connecting…"; released, the text stays and its message appears. Fails without the fix (the composer was enabled, and text typed then was erased). `ui/src/useAgent.test.ts`: "has no conversation to write to until the server has sent one, on every connection" — also after a reconnection. |
