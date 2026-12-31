# Scenario coverage — file-versions

| Scenario | Status | Evidence |
| --- | --- | --- |
| AnAgentRewriteKeepsTheEarlierContent | covered | `server/test/fileVersionsWire.test.mjs` — embedded: and rpc: AnAgentRewriteKeepsTheEarlierContent… (exact bytes, BOM and CRLF) |
| OneVersionPerTurn | covered | `server/test/fileVersions.test.ts` — OneVersionPerTurn; `server/test/fileVersionsWire.test.mjs` — embedded: and rpc: a write then an edit in one turn |
| AViewerSaveKeepsTheEarlierContent | covered | `server/test/fileVersionsWire.test.mjs` — AViewerSaveKeepsTheEarlierContent |
| AnUnchangedFileMakesNoVersion | covered | `server/test/fileVersions.test.ts` — AnUnchangedFileMakesNoVersion |
| AFailedCopyDoesNotStopTheAgent | covered | `server/test/fileVersionsWire.test.mjs` — AFailedCopyDoesNotStopTheAgent |
| AScriptOverwritesAnOpenedDocument | covered | `server/test/fileVersionsWire.test.mjs` — embedded: and rpc: overwritten and deleted by bash; `e2e/file-versions.spec.ts` — a rewrite is compared and undone, a script's too |
| AChangeFromOutsideIsNotTheAgents | covered | `server/test/fileVersions.test.ts` — AChangeFromOutsideIsNotTheAgents; `ui/src/components/FileVersionsDialog.test.tsx` — says what changed the file next |
| AnUntouchedFileIsNotCopied | covered | `server/test/fileVersions.test.ts` — AnUntouchedFileIsNotCopied |
| CompareAndRestore | covered | `server/test/fileVersionsWire.test.mjs` — CompareAndRestore…; `ui/src/components/FileVersionsDialog.test.tsx` — CompareAndRestore; `e2e/file-versions.spec.ts` |
| ABinaryVersionIsRestored | covered | `server/test/fileVersionsWire.test.mjs` — ABinaryVersionIsRestored; `e2e/file-versions.spec.ts` |
| AConcurrentChangeIsNotOverwritten | covered | `server/test/fileVersionsWire.test.mjs` — AConcurrentChangeIsNotOverwritten; `ui/src/components/FileVersionsDialog.test.tsx` — AConcurrentChangeIsNotOverwritten; `e2e/file-versions.spec.ts` |
| RestoringNeedsWriteAccess | covered | `server/test/fileVersionsWire.test.mjs` — RestoringNeedsWriteAccess; `ui/src/components/FileVersionsDialog.test.tsx` — RestoringNeedsWriteAccess |
| VersionsSurviveARestart | covered | `server/test/fileVersionsWire.test.mjs` — embedded: and rpc: …then VersionsSurviveARestart |
| TheOldestGoFirst | covered | `server/test/fileVersions.test.ts` — TheOldestGoFirst; the total is held as versions are added |
| TheOldestIsStillRestored | covered | `server/test/fileVersionsWire.test.mjs` — TheOldestIsStillRestored; `server/test/fileVersions.test.ts` — a version in use is not erased by the limits |
| LimitsAreConfigured | covered | `server/test/fileVersions.test.ts` — LimitsAreConfigured; `server/test/fileVersionsWire.test.mjs` — TheOldestIsStillRestored (maxPerFile), EraseAndTurnOff (enabled), over a real server |
| ATooLargeFileIsExplained | covered | `server/test/fileVersions.test.ts` — ATooLargeFileIsExplained; `ui/src/components/FileVersionsDialog.test.tsx` — ATooLargeFileIsExplained |
| SecretsAreNotKept | covered | `server/test/fileVersions.test.ts` — SecretsAreNotKept |
| TheAgentCannotReadVersions | covered | `server/test/fileVersionsWire.test.mjs` — TheAgentCannotReadVersions (read, ls, grep); `server/test/confinedBashMxc.test.ts` — TheAgentCannotReadVersions (the shell, under real MXC: runs on CI's Windows job) |
| EraseAndTurnOff | covered | `server/test/fileVersionsWire.test.mjs` — erased from the disk, EraseAndTurnOff; `ui/src/components/FileVersionsDialog.test.tsx` — EraseAndTurnOff; `e2e/file-versions.spec.ts` |
