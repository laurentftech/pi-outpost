# Scenario coverage

`openBinaryWire` runs a real server and replaces the system's launcher on `PATH`. Linux and macOS record what was opened;
on Windows a harmless program takes `explorer.exe`'s name, and the acknowledgement is what is checked. A real opening on
Windows 11 was watched by hand: Notepad came up in front of a UTF-16 text.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| ABinaryFileOpensInItsApplication | covered | `server/test/openBinaryWire.test.mjs`: a small and a 3 MB file, one launcher call each with its path; `e2e/open-binary.spec.ts`: the double-click |
| ThePreviousFileIsShownAgain | covered | `ui/src/useAgent.test.ts`: the file, its content and the tabs, also when the user has gone on to another; `e2e/open-binary.spec.ts` |
| AProgramIsNotStarted | covered | `server/test/nativeOpening.test.ts`: names and contents; `server/test/openBinaryWire.test.mjs`: no launcher call |
| FromAnotherDeviceNothingOpensHere | covered | `server/test/nativeOpening.test.ts`: network, tailnet, proxy, SSH; `server/test/openBinaryWire.test.mjs`: a forwarded connection, no launcher call |
| OnlyTheTreesGestureOpens | covered | `server/test/openBinaryWire.test.mjs`: a plain read and one with a digest; `ui/src/useAgent.test.ts`: only the tree asks |
| TextStaysInTheViewer | covered | `server/test/openBinaryWire.test.mjs`: read, refused for its size, no launcher call |
