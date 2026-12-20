# A grant may name one file to read

## Why

An application that writes its log directly in the home directory (`~/app.log`) left the agent no way to read it:
the only folder holding the file is the home directory itself, which is never granted. The user could neither allow
the file nor move the refusal.

## What Changes

- `run_with_grant` takes an existing file, read only, where it takes a directory: the command reads that file and
  nothing else beside it.
- A write grant of an existing file is refused before anyone is asked, naming the folder to ask for: writing one file
  cannot be held alike by every runner (an editor or a rotating log writes beside it and renames).
- A hidden file directly in the home directory (`.netrc`, `.git-credentials`, `.bashrc`) is never granted, even to
  read: those are the user's credentials and what their shell runs. Directories in the home directory are unchanged.
- The refusal of the home directory itself says to name the file inside it; the tool's description and guidelines
  say a file is granted by naming it.

- An "always" answer for a file is applied to later launches while the file exists (it was silently dropped:
  only existing directories were).

A path that does not exist is still taken as a directory, as before. `sandbox.readOnlyPaths` still names directories.

## Impact

- `server/src/sandboxGrants.ts`, `sandboxGrantTool.ts`, `sandbox.ts` (`allowRuleGrant`), `sandboxOutsideTool.ts` (one sentence).
- No protocol change: a grant's `directories` entries may name a file; the dialog already shows each as `read <path>`.
- Docs: `docs/sandboxing.md` (grants section).
