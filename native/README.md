# pi-outpost, precompiled

[pi-outpost](https://github.com/laurentftech/pi-outpost) is a web interface for the pi coding agent. This package holds
the same program compiled ahead of time for one system: it starts faster and uses less memory than the `pi-outpost`
package, and does the same things.

| System | Installation |
| --- | --- |
| Windows x64 | `npm install -g @pi-outpost/native-windows-x64` |
| Linux x64 (glibc) | `npm install -g @pi-outpost/native-linux-x64` |
| macOS on Apple silicon | `npm install -g @pi-outpost/native-macos-arm64` |
| macOS on Intel | `npm install -g @pi-outpost/native-macos-x64` |

On Linux, the agent's sandboxed shell also needs `bubblewrap`, `slirp4netns`, `iptables` and `iproute2`: `sudo apt install bubblewrap slirp4netns iptables iproute2` on Debian and Ubuntu.

Then run `pi-outpost-native`. The command is `pi-outpost-native`: where the documentation says `pi-outpost`, type that instead. Both packages can be
installed side by side; they read the same configuration.

No install script needs approving, and nothing is downloaded from outside your npm registry.

- The program is not signed. If an antivirus or your organisation's rules block it, use `pi-outpost`, which runs on Node.
- The extensions you add start their own helpers with Node: keep Node on your `PATH`.
- It is compiled with Bun's ahead-of-time compiler, which Bun calls experimental.

[Documentation](https://laurentftech.github.io/pi-outpost/) · [Which one to choose](https://github.com/laurentftech/pi-outpost/blob/main/docs/getting-started.md#a-precompiled-program)
