# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/session-change-feedback/` (6 scenarios).

| Scenario | Status | Evidence |
| --- | --- | --- |
| TheWaitIsShownAtOnce | covered | `ui/src/useAgent.test.ts`, "TheWaitIsShownAtOnce: …": `switchSession` sends `switch_session` with the path, `sessionChange` holds the path and the title, and the `session_replaced` snapshot clears it. The fade and the status in the real page: running-app exercise (below), steps 1 and 5. |
| ASecondAskIsNotSent | covered | `ui/src/useAgent.test.ts`, "ASecondAskIsNotSent: …": after one switch, a second `switchSession` and a `newSession` add no frame, and `sessionChange` still names the first. Running app, step 2: a double-click, the menu reopened and another session clicked, and **+ new** during the wait, landed on the first ask with no "already in progress" error. |
| TheCurrentSessionIsNotReopened | covered | `ui/src/components/Header.test.tsx`, "TheCurrentSessionIsNotReopened: …": clicking the row of the current session calls no `onSwitchSession` and closes the menu. Running app, step 3: no status appears. |
| TheWaitEndsWithTheAnswer | covered | `ui/src/useAgent.test.ts`, "TheWaitEndsWithTheAnswer: …": an `error` clears `sessionChange`, and a new `switchSession` is sent. Running app, step 6: a session deleted on disk while listed ends the status with "Unknown session", and the conversation shown is unchanged. |
| TheWaitEndsWithTheConnection | covered | `ui/src/useAgent.test.ts`, "TheWaitEndsWithTheConnection: …": `newSession` sets the state with no path, and a socket close clears it. Running app, step 4: a reload mid-switch shows no status once connected. |
| AVetoedChangeIsAnswered | covered | `server/test/sessionChangeAnswered.test.mjs`, "AVetoedChangeIsAnswered: …": with an extension vetoing every change, `switch_session` to a saved session and `new_session` are each answered with the exact error, no `session_replaced` follows, and a second page connects on the same session. Without the server change the test fails (checked). |

## Running-app exercise

A real server (scripted provider, plus an extension that takes 3 s to load and 3 s to start, standing in for many extensions), the built web UI, and Chromium driven by Playwright. Switches took 4.5 s (server log: "session switch took 4.1s — session and extension load 3.0s, extension bind 1.0s"). 17 checks passed: the status appears 50 ms after the click and names the conversation; the conversation fades, then shows the opened conversation; the second-pass steps above; no page errors.
