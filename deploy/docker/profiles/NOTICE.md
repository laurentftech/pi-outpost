# Docker policy provenance

The seccomp baseline and AppArmor profile are derived from Moby profiles, commit 4b8214fc4971e06172938a1f1554ccff6647ee80:
https://github.com/moby/profiles/tree/4b8214fc4971e06172938a1f1554ccff6647ee80

Copyright The Moby Authors. Apache-2.0; see LICENSE in this directory.

Changes for landstrip 0.27.12 (checked by deploy/docker/test.mjs):
- Seccomp keeps the upstream default-deny policy. It adds the exact clone flags used for user/PID/mount/IPC namespaces (`CLONE_NEWUSER | CLONE_NEWPID | CLONE_NEWNS | CLONE_NEWIPC | SIGCHLD`, compared for equality), two mount flag combinations (private propagation and read-only nosuid/nodev/noexec procfs), and pidfd_getfd with flags 0 for the native socket broker. Kernel ptrace checks still apply; CAP_SYS_PTRACE is not granted.
- AppArmor keeps the upstream protected proc/sys paths and peer signal/ptrace rules, uses ABI 4.0 with explicit Unix networking, and permits user namespaces and these two mounts instead of denying all mounts.
- Compose separately unmasks system paths so a user namespace can mount its private procfs. No Linux capability is added. These are explicit Docker policy exceptions; this recipe does not use Docker's unchanged default profile.

Changes for MXC's Linux executor (`seccomp-mxc.json`, checked by scripts/mxc-linux/test.sh with @microsoft/mxc-sdk 1.0.1 and 1.1.0):
- The same upstream default-deny baseline, without landstrip's exceptions. It allows `clone`, `unshare`, `setns`, `mount`, `umount2` and `pivot_root` with any arguments: Bubblewrap's user, PID, mount and network namespaces and the mounts made inside them. Removing any one of the six stops MXC from confining. No Linux capability is added; the test runs with all of them dropped.

History:
- landstrip 0.20.20 to 0.20.26 created user, PID and mount namespaces only; the clone rule then allowed `CLONE_NEWUSER | CLONE_NEWPID | CLONE_NEWNS | SIGCHLD`.
- landstrip 0.22's `container` backend also creates an IPC namespace, and failed `landstrip doctor` under that rule with `clone sandbox namespaces: Operation not permitted (os error 1)`. Measured with strace on `doctor` and on `run` with open and proxy-only network policies: the only namespace call is `clone(CLONE_NEWNS | CLONE_NEWIPC | CLONE_NEWUSER | CLONE_NEWPID | SIGCHLD)`; the two mounts and `pidfd_getfd` flags are unchanged; `clone3` keeps answering ENOSYS (upstream rule, its flags cannot be filtered) and the C library falls back to `clone`. The rule now names that exact value, so landstrip 0.20.x is refused by this profile: the profile follows the pinned version.
- landstrip 0.22.7 to 0.22.11 make the same namespace and mount calls as 0.22.6, on `doctor` and on `run`. From 0.22.12, `doctor` also probes a private root (tmpfs mounts, `open_tree`, `mount_setattr`, `move_mount`, `pivot_root`), which this profile refuses: the recipe stays on 0.22.11 rather than allow them for a self-check.
- landstrip 0.27.12 mounts its private procfs read-only (`MS_RDONLY | MS_NOSUID | MS_NODEV | MS_NOEXEC`, 15 where 0.22.11 passed 14), and its `doctor -s container` probes nothing more than `run` does. Measured with strace on both; the `clone` flags, the propagation mount and `pidfd_getfd` are unchanged. Both profiles name the read-only mount alone, so 0.22.x is refused by them.
