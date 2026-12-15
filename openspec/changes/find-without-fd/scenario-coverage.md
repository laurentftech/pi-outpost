| Scenario | Status | Evidence |
| --- | --- | --- |
| FindWorksWithoutFd | covered | `server/test/findFiles.test.ts`: 13 patterns through the sandbox's tool with no fd, the same 13 checked against fd itself where it is installed, the limit, a folder outside, links, and fd asked for once |
| DoctorNamesAMissingRipgrep | covered | `server/test/doctor.test.ts`: the warning, the file on Windows and Linux, the folder, and its line in the report |
| FindWorksWithoutASandbox | covered | `server/test/findFiles.test.ts`: real pi sessions without a sandbox, first failing without pi-outpost, then answering through its RPC extension and through the server's hook; inactive by default; an extension's own `find` kept |
