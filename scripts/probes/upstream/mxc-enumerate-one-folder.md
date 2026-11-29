# Draft issue for microsoft/mxc — a listing of one folder, not its subtree

**Filed as https://github.com/microsoft/mxc/issues/1866 on 2026-11-30.** Searched first: no open or closed issue asks for it.
#1162 added `fs_enumerate`; #1461 is about the volume root (see "Related" below).

---

**Title:** PSEC: `enumeratePaths` exposes the names of a folder's whole subtree; allow one folder alone

### Relevant area(s)

Windows (ProcessContainer / BaseContainer, `processContainer.filesystem.enumeratePaths`)

### Brief description of your issue

A path in `enumeratePaths` lets the workload list that folder **and every folder below it**: the
names of the whole subtree become visible (not their contents, which stay unreadable). A sandbox
that only needs to walk *down* a path — list `C:\Users\me` to resolve `C:\Users\me\tools\bin` — so
discloses every file and folder name under it: other projects, `.ssh`, mail stores.

A tool needs the folders above it enumerable: Node's `realpathSync` and PowerShell `-File` resolve a
path by its parents. Without a non-recursive form, a whitelist policy has to choose between those
tools failing and the names of everything above them being listable.

### Steps to reproduce

1. ProcessContainer request with `readonlyPaths = ["C:\\work\\tools"]` and
   `enumeratePaths = ["C:\\work"]`.
2. In the workload: `Get-ChildItem C:\work\other\secret -Recurse -Name`.

### Expected behavior

An option — per entry, or a separate list — whose folders can be listed themselves, while their
subfolders stay unlistable unless named too. `C:\work` lists `tools` and `other`; `C:\work\other`
does not list.

### Actual behavior

`C:\work\other\secret` and everything below it are listed by name (their contents stay unreadable).

### Related

- #1461 — the volume root of a granted path cannot be opened for attributes. That is why a sandbox
  enumerates a drive's root at all (Node lstats `D:\` before any path on it); fixed, the drive-wide
  listing goes, and this issue is what remains for the folders between the root and a tool.
- #1162 — added `fs_enumerate` to BaseContainer.

### Environment

`@microsoft/mxc-sdk` 1.1.0, Windows 11 24H2/25H2 (`base-container` tier). Measured by pi-outpost
(`server/test/windowsSandboxReachMxc.test.ts`, `docs/sandboxing.md`).
