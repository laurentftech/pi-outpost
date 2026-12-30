# Scenario coverage

`bundleExtensions.test.ts` bundles with a real Bun, which CI fetches. `builtInProgram.test.mjs` compiles a real program: the
`native` job of `release.yml` runs it on Windows, Linux and macOS, and it was run on Windows 11 for this change.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AnExtensionRunsWhereItWasNeverInstalled | covered | `native/builtInProgram.test.mjs`: a compiled program, its extension's folder deleted, answers over the WebSocket with the dependency's text, the file's and its own version |
| OnlyTheNamedExtensionsAreIn | covered | `server/test/bundleExtensions.test.ts`: another extension lies beside the named one; the files placed are listed exactly |
| TheOptionNeedsTheNativeBuild | covered | `server/test/bundleExtensions.test.ts`: refused alone, with a plain `build-exe`, and with `update --native` |
| AMissingImportIsNamed | covered | `server/test/bundleExtensions.test.ts`: real Bun; extension, file and package named, an optional one not. That a failed bundling leaves no program: the test "one that Bun cannot bundle…" of the same file |
| AFolderWithoutAnExtensionIsRefused | covered | `server/test/bundleExtensions.test.ts`: the folder named, and the output folder still empty |
| NoSecondCopyOfPi | covered | `server/test/bundleExtensions.test.ts`: an extension with its own copy, which throws if loaded, gets this program's `SessionManager`; the copy is absent from the files listed under OnlyTheNamedExtensionsAreIn |
| TwoProjectsDoNotShareState | covered | `server/test/builtInExtensions.test.ts`: pi's own resource loader, two projects |
| AReloadStartsAfresh | covered | `server/test/builtInExtensions.test.ts`: the same loader, reloaded. That evaluating bundled code again resets its modules: NoSecondCopyOfPi's test, with real Bun output |
| TurnedOffInTheSettings | covered | `server/test/builtInExtensions.test.ts`: agent's and project's settings, skills absent; `native/builtInProgram.test.mjs`: in a project that turns it off, neither its command nor its skill exists |
| TheInstalledCopyRuns | covered | `server/test/builtInExtensions.test.ts`: installed, named by path, and in the agent's folder; the built-in one is not among those loaded |
| AConfiguredCopyThatIsMissingDoesNotCount | covered | `server/test/builtInExtensions.test.ts` |
| TheRpcRuntimeGetsThemToo | covered | `server/test/builtInExtensions.test.ts`: the arguments made, and their order |
| TheTwoKindsAreApart | covered | `ui/src/components/BuiltInExtensions.test.tsx`: both lists rendered, buttons in one only |
| AReplacedOneSaysByWhat | covered | `ui/src/components/BuiltInExtensions.test.tsx` |
| NothingBuiltInShowsNothing | covered | `ui/src/components/BuiltInExtensions.test.tsx` |

Also driven by hand on Windows, in a program holding three published extensions: their tools (one with a native module, one
through a real MCP server) in the embedded and RPC runtimes, and Settings in Chromium with two projects, opened and closed
repeatedly, without a page error.
