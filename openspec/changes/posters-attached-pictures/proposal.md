# Proposal

## Why

Someone attaches their pictures to a message in pi-outpost and asks for a poster decorated with them. The agent sees the pictures but has no file to name: an image up to 7 MB goes to the model as bytes, and no copy is made in the project. The posters skill then has it lay out empty frames for the person to fill one by one.

A picture already in the project has no such problem: the agent writes a frame naming the file, and the editor fills it. What is missing is the step from the message to a file.

## What Changes

- **A tool, `attached_pictures`**, lists the pictures the person attached to the conversation and writes the ones the agent names to files of the project. The bytes are already in the session, so nothing has to be attached again, and it works after a compaction.
- **Nothing is written until a request needs a file.** Attaching a screenshot still leaves the project as it was.
- **The posters skill uses it**: attached pictures are saved beside the poster and placed through `data-picture-file`, in a new poster or around a finished one, instead of frames left empty.
- **A frame filled on opening takes a picture of its own size**, not one 1200 pixels wide, so that a border of small pictures stays under the 8 MB a poster may weigh.

Out of scope: the picture folder and card made for Claude Desktop, whose extension cannot receive an attachment; Open WebUI, which hands no attachment to a tool server; editing or converting pictures; keeping a copy of every attachment.

## Capabilities

### New Capabilities
- `attached-pictures`: listing the conversation's attached pictures and saving the chosen ones in the project.

### Modified Capabilities
- `poster-files`: how the agent places attached pictures, and the size of a picture filled on opening.

## Impact

- `server/src/`: a new tool beside `posterPicturesTool.ts`, registered in the three runtimes and in `DEFERRED_TOOLS`; writing goes through `assertWritableDestination` (`extractionOutput.ts`).
- `posters/src/editor.ts`: the size of a picture filled on opening. `skills/posters/SKILL.md`: the rule on the person's own pictures. `posters/src/guide.ts`, shared with hosts that cannot do this, said that an attached picture can never be placed; it now says that it takes a tool giving attached pictures as files.
- `composer-file-upload` is unchanged: an image within the limit is still attached without a copy.
- Docs: `docs/features.md`, `CHANGELOG.md`.
- No new permission: files are written only where the agent may already write.
