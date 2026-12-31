## Why

In a long conversation the reader looks for one of their own questions by scrolling past everything the agent did in between.
Search and the analysis panel lead there, but both have to be opened, and neither shows where the reader is.

## What Changes

- A map in the left margin of the conversation: one mark for each message of the user, those whose exchange is on screen
  highlighted. Pointing at a mark shows the beginning of the message; a click goes to it.
- A mark on top says that earlier messages are not loaded, and loads them.
- The map takes no room from the conversation. It is absent when there is nothing to navigate (one message, or everything fits
  on screen) and when the margin is too narrow, as on a phone.
- Going to a message from the map or from the analysis panel no longer animates when the system asks for reduced motion.

## Not in this change

- Marks for the agent's replies, its files or its errors: the analysis panel ranks those.
- A setting to hide the map.

## Impact

- New: `ui/src/components/ConversationMap.tsx`; `ui/src/App.tsx` draws it, `ui/src/useConversationJump.ts` learns to align a
  target with the top. No protocol or server change.
