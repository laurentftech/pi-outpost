| Scenario | Status | Evidence |
| --- | --- | --- |
| AnotherAgentGetsTheOfficeTools | covered | `server/test/officeMcp.test.ts`: the real entry point started over stdio with the SDK's client; the exact tool list, `pptx_create`'s description and required fields, the instructions naming both skills and carrying a tool guideline; a deck and a document written in the project and read back with `docx_extract`; a refused argument returned as an error naming it |
| PathsStayInTheProject | covered | `server/test/officeMcp.test.ts`: `docx_create` to an absolute path outside is an error and the outside folder stays empty; `pptx_extract` through `..` is an error |
| MistakesStartNothing | covered | `server/test/officeMcp.test.ts`: no server, another server, an unknown renderer, an option without value, an unknown option, a missing template: exit 2, a `pi-outpost:` line on stderr, nothing on stdout |
| TheSkillsComeWithTheServer | covered | `server/test/officeMcp.test.ts`: `SkillsClient` lists exactly the two skills and reads each, verified, equal to `skills/<name>/SKILL.md` |
| TheSkillsCanBeCopied | covered | `server/test/officeMcp.test.ts`: `--write-skills .opencode/skills` writes both files, equal to the shipped ones, and prints each path |
| TheToolsStayWithoutTheSkills | covered | `server/test/officeMcp.test.ts`: a server with no skills folder lists every tool, the client sees no skills extension, one warning names both skills |
