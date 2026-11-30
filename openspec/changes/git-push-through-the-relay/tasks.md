# Tasks

- [x] 1. `server/src/registryRelay.ts`: `registerGit` and `forwardGit` — git's smart HTTP only, the credential added, request and answer streamed, an upstream 401 answered 403 with a sentence.
- [x] 2. A push asks the user (`askPush` on `info/refs?service=git-receive-pack`); the POST is refused without an approval from the last ten minutes.
- [x] 3. `server/src/gitHostCredentials.ts`: `gitHostAuthorizations` reads the saved hosts as `Authorization` headers, for the server only.
- [x] 4. `server/src/terminalSandbox.ts`: `gitRelayConfig` (`url.<relay>.insteadOf`, and `http.<relay>.proxy` empty on the loopback route); `appendGitConfig` counts from the command's own environment.
- [x] 5. `server/src/confinedBash.ts` and `server/src/sandbox.ts`: the confined shell is given the relay for every saved host; a push is put to the grant broker.
- [x] 6. The MSYS2 object-directory note, appended once.
- [x] 7. Tests: a real `git http-backend` behind HTTP Basic, real git cloning, fetching and pushing through the relay; a confined command under landstrip.
- [x] 8. Docs: `docs/sandboxing.md`.
