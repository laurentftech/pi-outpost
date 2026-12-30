# `mkdir -p` with an absolute path failed under MXC on Windows

Status: **closed, nothing to post** (2026-12-29). Microsoft has fixed it.

- **Cause:** GNU `mkdir -p` and `install -d` enter each parent folder with `chdir`, and MXC refused to enter a read-only
  folder (`STATUS_ACCESS_DENIED`). Neither Git for Windows nor pi-outpost was at fault; `cmd`'s `cd /d C:\` was refused too.
- **Known as:** microsoft/mxc#1467 (closed) and microsoft/mxc#1823 (open on 2026-12-29).
- **Fix:** KB5132057, builds 26200.10075 and 26300.10075. On 24H2, KB5135566 (build 26100.10248) includes it, for the
  Enterprise and Education editions only.

Measured with MXC SDK 1.3.0 and Git for Windows snapshot `2.98.0-rc2.windows.1-8-gbc7d710cfd`:

| Policy | 26100.9711 | 26300.9711 | 26300.10251 |
|---|---|---|---|
| `C:\` in `readonlyPaths` | fails | fails | works |
| `C:\` and the other parents in `enumeratePaths` | not measured alone | not measured | works |
| pi-outpost's own policy | fails | not measured | works |

A parent folder that the policy does not name at all is still refused, as it should be.
