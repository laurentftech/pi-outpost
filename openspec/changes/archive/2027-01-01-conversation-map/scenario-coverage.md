# Scenario coverage — conversation-map

| Scenario | Status | Evidence |
| --- | --- | --- |
| OneMarkPerMessage | covered | `ui/src/components/ConversationMap.test.tsx` — OneMarkPerMessage: the user's messages only, by their place in the conversation; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling |
| TheExchangesOnScreenAreHighlighted | covered | `ui/src/components/ConversationMap.test.tsx` — TheExchangesOnScreenAreHighlighted: they follow the scroll, an exchange longer than the screen included; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling |
| NothingToNavigate | covered | `ui/src/components/ConversationMap.test.tsx` — NothingToNavigate: one message, or a conversation that fits on screen; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling (one message) |
| NoRoomNoMap | covered | `ui/src/components/ConversationMap.test.tsx` — NoRoomNoMap: absent in a narrow margin, back when it widens; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling (700 and 390 px, then 1400) |
| APreviewOfTheMessage | covered | `ui/src/components/ConversationMap.test.tsx` — APreviewOfTheMessage: shown beside the pointed mark, gone with the pointer; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling |
| AClickGoesToTheMessage | covered | `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling (at the top, highlighted, and still there after a reply streamed meanwhile) |
| KeyboardOnTheMap | covered | `ui/src/components/ConversationMap.test.tsx` — KeyboardOnTheMap: one Tab stop, arrows, Home and End between the marks; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling (ArrowUp then Enter) |
| ReducedMotionGoesAtOnce | covered | `ui/src/useConversationJump.test.tsx` — ReducedMotionGoesAtOnce: no animated scroll when the system asks for less motion; `e2e/conversation-map.spec.ts` — the map leads to each message, and survives rough handling (position read right after the click) |
| EarlierMessagesAreLoadedFromTheMap | covered | `ui/src/components/ConversationMap.test.tsx` — EarlierMessagesAreLoadedFromTheMap: said above the first mark, loaded once at a time; `e2e/conversation-map.spec.ts` — earlier messages are loaded from the map, without moving the reader |
