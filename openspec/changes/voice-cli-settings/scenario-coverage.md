| Scenario | Status | Evidence |
| --- | --- | --- |
| DictationIsTurnedOnAndOff | covered | `server/test/voiceCommand.test.mjs`: the real command; the value read back after each, the file named, the missing engine said and no longer once installed |
| NothingElseInTheFileChanges | covered | `server/test/voiceCommand.test.mjs`: a file with tabs, CRLF and another setting; its content, layout and (outside Windows) permissions kept, no working file left |
| AnotherConfigurationIsNamed | covered | `server/test/voiceCommand.test.mjs`: `--profile` writes the profile, the project's file is byte for byte the same |
| NoConfigurationFile | covered | `server/test/voiceCommand.test.mjs`: exit 1 naming `pi-outpost init`, the folder still empty |
| ASpeechServerIsNamed | covered | `server/test/voiceCommand.test.mjs`: the request for the list carries the key; the file read back, the key in neither it nor the output |
| AModelTheServerDoesNotHave | covered | `server/test/voiceCommand.test.mjs`: exit 1, the names shown without their control characters, the file byte for byte the same |
| TheModelIsNotGiven | covered | `server/test/voiceCommand.test.mjs`: the same |
| TheServerCannotBeAsked | covered | `server/test/voiceCommand.test.mjs`: a closed port, a 401 and a page; each written, with its own reason |
| TheInstallerOffersToTurnItOn | covered | `server/test/voiceCommand.test.mjs`: the exact question, the file read back, nothing asked when already so. `server/test/voiceInstall.test.ts`: offered by a real installation, only once it works, with the model only when it is elsewhere |
| TheInstallerIsDeclined | covered | `server/test/voiceCommand.test.mjs`: declined, nobody to ask, no file: unchanged. `server/test/voiceInstall.test.ts`: without an agreement the last line printed is the setting to write |
