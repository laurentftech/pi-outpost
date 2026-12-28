# pi-outpost, precompiled for Windows

[pi-outpost](https://github.com/laurentftech/pi-outpost) is a web interface for the pi coding agent. This package holds
the same program compiled ahead of time for Windows x64: it starts faster and uses less memory than the `pi-outpost`
package, and does the same things.

```powershell
npm install -g @pi-outpost/native-windows-x64
pi-outpost-native
```

The command is `pi-outpost-native`: where the documentation says `pi-outpost`, type that instead. Both packages can be
installed side by side; they read the same configuration.

No install script needs approving, and nothing is downloaded from outside your npm registry.

- The program is not signed. If an antivirus or your organisation's rules block it, use `pi-outpost`, which runs on Node.
- The extensions you add start their own helpers with Node: keep Node on your `PATH`.
- It is compiled with Bun's ahead-of-time compiler, which Bun calls experimental.

[Documentation](https://laurentftech.github.io/pi-outpost/) · [Which one to choose](https://github.com/laurentftech/pi-outpost/blob/main/docs/getting-started.md#a-precompiled-program-for-windows)
