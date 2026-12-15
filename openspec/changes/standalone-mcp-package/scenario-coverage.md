| Scenario | Status | Evidence |
| --- | --- | --- |
| NpxStartsTheOfficeServer | covered | `mcp-server/test/main.test.ts`: the published bin started over stdio with the SDK's client gets server name `pi-outpost-office` and exactly the 11 `pptx_*`/`docx_*` tools `pi-outpost mcp office` serves; `office --write-skills` writes both skills, byte-equal to the shipped ones; no server or an unknown one exits 2 with nothing on stdout |
| FullPackageUnchanged | covered | `server/test/officeMcp.test.ts`: the command suite (help, every usage error exits 2) and the stdio suite run against the untouched `pi-outpost mcp office` path |
