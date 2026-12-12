# Tasks

## 1. Real Tailscale behaviour

- [x] 1.1 With the user's go-ahead for the test machine, record what `tailscale status --json`, `serve status --json`, turning one port on and turning only that port off really do, in a probe kept under `scripts/probes/`. Verify: the recorded outputs, with names anonymised, are checked in as fixtures and the machine's Serve state is the same before and after.

## 2. Devices and pairing on the server

- [x] 2.1 Device store: create, check, remove, drop after 90 days, reload after restart, refuse an unreadable file. Verify: unit tests, including file mode (POSIX) and that the file holds no token.
- [x] 2.2 Pairing codes: two minutes, once, newest only, forgiving input. Verify: unit tests with a controlled clock.
- [x] 2.3 Turn the token check into one that returns the shared credential, a device or nothing, and use it on every route. Verify: a test that enumerates the server's routes and tries the shared, device, removed and missing token on each.
- [x] 2.4 Routes for pairing, issuing a code, listing and removing, with shared-token-only, Host, Origin and rate-limit checks. Removal closes the device's sockets. Verify: wire tests for each scenario of PairingAttemptsAreLimited, DeviceList and DevicesCannotEnrolDevices, and that no secret reaches the output.

## 3. Sharing on the tailnet

- [x] 3.1 Tailscale module: find the executable, read its state, choose a port, turn on, confirm, turn off. Verify: tests against the fixtures of 1.1 through a fake executable that also runs on Windows, covering every scenario of TailscaleReadiness and RespectExistingServe.
- [x] 3.2 Shared origin at run time in the Origin, CORS and Host checks, restored at startup. Verify: wire tests with a generated and a configured token, before sharing, after, and after turning it off.
- [x] 3.3 Rewrite the Tailscale section of `docs/deployment.md` around Connect a phone, keeping the manual steps and correcting the stop command. Verify: the documented commands match the probe of 1.1.

## 4. Interface

- [x] 4.1 Pairing link and typed code in the browser token flow, never in the embedded widget. Verify: component tests for each new BrowserTokenFlow scenario.
- [x] 4.2 Connect a phone in Settings: readiness, confirmation, QR code with countdown, who joined, device list and removal. Verify: component tests, and the QR image decoded back to the expected address.
- [x] 4.3 On a paired device, offer only Disconnect this device. Verify: component test.
- [x] 4.4 Document connecting, removing a lost phone and the limit of removal in `docs/how-to.md` and `docs/features.md`. Verify: links checked and steps followed on the running app.

## 5. Command line

- [x] 5.1 `pi-outpost pair`, its help text and `docs/command-line.md`. Verify: tests for the four PairCommand scenarios, and the terminal QR decoded.

## 6. Integration checks

- [x] 6.1 Drive the rebuilt app with Playwright: pair a second browser, remove it while it works, then the destructive pass (double clicks, expired code, server killed mid-pairing, Tailscale stopped under the panel). Verify: DOM and device file read back after each.
- [ ] 6.2 End to end on the user's Mac and phone over the tailnet. Verify: the user scans, sends a prompt, opens a file, and is disconnected on removal.
- [x] 6.3 Scenario matrix in `scenario-coverage.md`. Verify: `npm run check:scenarios` and strict validation pass.

## 7. Turning it off

- [x] 7.1 `server.connectPhone: false` refuses pairing, sharing, paired devices and the shared address, and hides the section; documented in `docs/configuration.md` and `docs/how-to.md`. Verify: wire tests on a server that had a phone and a shared address, and an interface test.

## Workflow follow-up

- Archive from `main` after the pull request is merged.
