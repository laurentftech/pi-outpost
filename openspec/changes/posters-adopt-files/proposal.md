# Proposal

## Why

The Posters extension lists posters from its hidden history only. A `.poster.html` file put in the folder by hand, received from a colleague or made in pi-outpost, is invisible to it: Claude had to retype the whole page through `create_poster`, which leaves a second file "(2)" and cannot carry pictures over.

## What Changes

- `list_posters` also lists the poster files of the folder that have no history.
- Opening one (`get_poster` or `show_poster`) takes it in as revision 1: same file, same name, pictures kept. The file itself is not rewritten until the first change.
- A file that is not a usable poster is refused when opened, with the reason, and left alone.

Out of scope: a file edited outside the editor once its poster has a history, and importing from outside the folder.

## Capabilities

### Modified Capabilities
- `mcp-poster-app`: which files of the folder are posters.

## Impact

`mcp/src/posters/store.ts` and the texts of `mcp/src/posters/server.ts`. No new tool, no new permission: the server still reads only the folder the person chose.
