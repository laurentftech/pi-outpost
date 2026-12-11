# Design

## pi's transport, its environment replaced

`createMcpExtension` takes `createTransport`. pi-outpost passes a factory that calls pi's own
`createDefaultTransport` — same command resolution, same `$VAR` and `!command` values, same
HTTP transport — and, for a stdio transport, builds the same class again with
`inheritEnv: false` and `env` = the allowed part of `process.env`, then the entry's own `env`
over it. The same class, because pi tells a stdio server by `instanceof` (its pid, its stderr in
the log). `createDefaultTransport` is not exported from the package root; it is imported by path,
as `extensionApproval.ts` already imports pi's `loadMcpConfig`.

## An allow list, not a deny list

A deny list (`*_KEY`, `*_TOKEN`) misses the secret named otherwise (`DATABASE_URL`, a cookie).
The allow list is the reference SDK's, plus what made servers fail without it: locale (`LANG`,
`LC_*`), temporary and XDG directories, and the network settings an office needs — `npx`
fetches the server itself, through the proxy, trusting the company's certificate. Names are
matched regardless of case: Windows spells `Path`.

## Not for pi-mcp-adapter

The adapter is an extension: its code spawns its servers with its own `resolveEnv`, inheriting
everything unless the entry says `"inheritEnv": false`. pi-outpost does not patch an
extension's spawning; the docs tell adapter users to set that flag and name what a server needs.
