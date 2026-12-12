# Tasks

- [x] 1.1 `ui/src/useAgent.ts`: `conversationReady`, set by a snapshot, cleared when a socket opens, closes or is refused; `ui/src/App.tsx` gives it to the composer.
- [x] 1.2 `ui/src/useAgent.test.ts`: not ready until the snapshot, on the first connection and on the next.
- [x] 1.3 `e2e/composer-before-hello.spec.ts`: the server's answer held back (fails without 1.1).
- [x] 2.1 `server/test/harness.mjs`: `waitForJsonFile`, replacing seven copies; `server/test/waitForJsonFile.test.mjs`.
- [x] 3.1 `tool-progress` 10 times (Chromium) and `document-tool-resume` 12 times (WebKit): no failure.
