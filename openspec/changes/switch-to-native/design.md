# Design

## Decisions

- **Uninstall, then install.** npm refuses the second package with `EEXIST`. `--force` would overwrite the command, but
  removing the other package afterwards may take the new command away with it.
- **A trial beside npm's global folder**, not in the temporary folder: it has the same rights and disk as the real
  installation, and is not mounted `noexec`. It also fills npm's cache, so the exchange need not wait for the network.
- **Put back at the exact version it had**, read from its `package.json`, not at the newest one.
- **Ctrl-C during the exchange** stops npm and not the command, which then puts the package back.
- **Never implied.** The program is not signed and its compiler is experimental: a plain `update` stays on Node.

## Risks

- On Windows a running server holds files of the package on Node: npm cannot remove it, nothing changes, and the command
  says to stop the server.
- A service that names the file of the Node package, rather than the command `pi-outpost`, must be edited: documented.
- Decision not recorded with OpenLore, which is unavailable in this environment.
