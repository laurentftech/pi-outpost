| Scenario | Status | Evidence |
| --- | --- | --- |
| FindWorksWithoutFd | covered | `server/test/findFiles.test.ts`: 13 patterns through the sandbox's tool with no fd, the same 13 checked against fd itself where it is installed, the limit, a folder outside, links, and fd asked for once |
| DoctorNamesAMissingRipgrep | covered | `server/test/doctor.test.ts`: the warning, the file on Windows and Linux, the folder, and its line in the report |
