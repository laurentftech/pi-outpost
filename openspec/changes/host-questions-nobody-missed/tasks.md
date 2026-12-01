# Tasks

## 1. Reconnection

- [x] 1.1 `resume` in the interface and the server. Verify: `workspaceResume.test.mjs`, `useAgent.test.ts`.
- [x] 1.2 Announce the activity when the embedded runtime has settled. Verify: `workspaceResume.test.mjs`.

## 2. Questions

- [x] 2.1 The grace, notices and quiet hosts in the broker. Verify: `sandboxGrantBroker.test.ts`.
- [x] 2.2 Host questions end with their command, push questions with their git. Verify: `confinedBash.test.ts`, `gitRelay.test.ts`.
- [x] 2.3 A refusal nobody gave is asked again by the proxy. Verify: `egressProxy.test.ts`.
- [x] 2.4 Notices in the interface; no answer while disconnected. Verify: `SandboxGrantNotices.test.tsx`, `SandboxGrantDialog.test.tsx`.

## 3. In the running app, and docs

- [x] 3.1 `e2e/sandbox-questions-away.spec.ts`, with a pass that tries to break it. It found the answer lost while disconnected.
- [x] 3.2 Real MXC on Windows 11 (2026-12-01): `e2e/sandbox-refusals-mxc-win.spec.ts`, "a command stopped on an unanswered host".
- [x] 3.3 `docs/sandboxing.md`, the scenario matrix, strict validation.
- [x] 3.4 Review by Mistral Large 4 (2026-12-01, reading files only: no search, no tests run). Two low
  findings, both confirmed. A command ending within the grace restarted it: reproduced by a failing
  test, then fixed by letting the timer run on, not by the fix it proposed (design D2). The spec
  promised a notice for an unanswered push: narrowed to connections.
