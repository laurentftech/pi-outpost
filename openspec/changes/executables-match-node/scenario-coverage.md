# Scenario coverage

CI runs these tests on Node. The wire tests (`*Wire.test.mjs`, `voice*.test.mjs`) start a real server; run with
`PI_OUTPOST_TEST_EXE`, they start an executable instead. All 65 files were run by hand that way on both executables, each
built outside the checkout on Windows x64.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| CompilingFromTheInstalledPackage | covered | `server/test/nativeBuild.test.ts`: the program is run before it is put at its path, with the compiler a stand-in. By hand, the real one: `pi-outpost` packed, installed by npm 12, Bun installed by npm; the program printed the package's version and `sandbox doctor` was verified |
| TheCompilerIsMissing | covered | `server/test/nativeBuild.test.ts`: refused with the npm command; the only commands run are version questions |
| TheCompilerIsAnotherVersion | covered | `server/test/nativeBuild.test.ts`: both versions named, whether found or given with `--bun`; the folder is empty after |
| EverySystemWithAPublishedProgramCompilesIt | covered | `server/test/nativeBuild.test.ts`: each system of `native/manifest.mjs`, with the compiler a stand-in: its name, and on macOS the signature before the first run. The real compiler: `.github/workflows/release.yml` runs the command on each system and compares the version printed |
| NativeIsRefusedElsewhere | covered | `server/test/nativeBuild.test.ts`: refused where no program is published, before any command, naming `build-exe` |
| DiagramsAreDrawnInAnExecutable | covered | `server/test/wordToolsWire.test.mjs`: in both runtimes, the Mermaid source is absent from the document and two pictures of more than 500 bytes are in it. Run on both executables |
| AnExecutableDictatesOnThisMachine | covered | `server/test/voiceTranscribe.test.mjs`: run on both executables with Node off the search path; the text, a crash, a cancel and the queue. By hand, the real engine answered in both |
| ABuiltExecutableHasWhatThePackageHas | covered | `server/test/exeCompanions.test.ts`: every file and package at its place, each dependent resolving its own version of a shared one, node-pty without other systems' files, and a user's `skills` folder untouched under `--force` |
| WhatIsNotInstalledIsSaid | covered | `server/test/exeCompanions.test.ts`: three absences named with their consequence, the rest placed |
| AnExtensionBesideAnotherSdkStaysConfined | covered | `server/test/seaInlineAssets.test.mjs`: an `.mjs` extension beside another SDK is given the program's, and its own without the change. `server/test/childSessionsWire.test.mjs`: a session it creates is refused a file outside the root, and loads no unapproved extension; run on both executables |
| AnExtensionsSubAgentStartsFromAnExecutable | covered | `server/test/childChannelWire.test.mjs`: a sub-agent in its own process is confined; run on both executables. `server/test/standalone.test.ts`: the path given to extensions is Node's |
| NoNodeForAnExtensionsHelper | covered | `server/test/standalone.test.ts`: without Node, or with a relative one, the path stays the program's, which refuses a script. The server goes on: `server/test/voiceTranscribe.test.mjs` run without Node |
| AnExecutableStartsTheRpcRuntime | covered | `server/test/btwWire.test.mjs`: a real pi child starts and answers, on both executables alone in a folder. `server/test/deferredToolsWire.test.mjs`: pi-outpost's tools reach the model from it. `server/test/rpc-resource-args.test.ts`: the carried tools are written, and again when altered |
| ACodemodeCardListsItsCallsInAnExecutable | covered | `server/test/codemodeNestedCallsWire.test.mjs`: both calls in the card, during the run and after a reload; run on both executables |
| TheInterfaceIsInside | covered | `server/test/embeddedWebAssets.test.mjs`: the interface's files are inlined and read back. By hand, each executable alone in an empty folder served the page and its script |
| SkillsAreAbsentAndSaidToBe | covered | By hand, each executable alone in a folder started, answered and listed no bundled skill. `docs/sea-packaging.md` states what is missing and how to supply it; `server/test/exeCompanions.test.ts` checks that a build without them says so |
