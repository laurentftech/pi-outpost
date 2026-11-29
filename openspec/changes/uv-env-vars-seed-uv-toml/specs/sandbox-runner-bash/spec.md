# Spec Delta

## ADDED Requirements

### Requirement: UVEnvVarsSeedTheSandboxUvToml

On Windows, with no `uv.toml` file but `UV_DEFAULT_INDEX` or `UV_PYTHON_INSTALL_MIRROR` set, pi-outpost
SHALL carry a synthesized `uv.toml` that uv accepts into the sandbox's `APPDATA`, its registry URLs through
the registry relay as a carried file's are. A `uv.toml` file SHALL be carried instead when there is one; with
neither, no copy SHALL be left. The `UV_*` variables themselves SHALL NOT reach the confined environment.

#### Scenario: UVEnvVarsSeedTheSandboxUvToml
- **GIVEN** a Windows host whose environment carries `UV_DEFAULT_INDEX=https://user:pass@nexus…/simple` and `UV_PYTHON_INSTALL_MIRROR=https://user:pass@nexus…/download`, and no `%APPDATA%\uv\uv.toml`
- **WHEN** a command launches confined, and the carried `uv.toml` is read where the sandbox's `APPDATA` points
- **THEN** it holds `python-install-mirror` and an `[[index]]` marked `default = true` (the file's form of `UV_DEFAULT_INDEX`), at the relay's URLs, with no credential in the file; when the variables are removed, the copy goes too; uv itself accepts the copy; and with a `uv.toml` file present, the file's content is the one carried
