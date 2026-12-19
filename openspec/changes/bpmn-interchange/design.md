# Design

## What counts as an edit

The editor changes a file merely by opening it: it adds a marker attribute or an empty diagram, drops a drawing it has no place for, and writes a moved step after the others. Asking the saved text to read exactly as the edited diagram therefore failed on most real files, and the fallback rewrote them whole.

The four documents are now compared as facts: each element with where it is, each attribute, each text. The saved text may differ from the edited diagram only where the file already differed from what the editor read. Order counts for waypoints alone. The place of a shape in the plane is still carried over, as it is drawing order.

## Writing from the file's text

Each tag, text and comment is written back from the file unless it changed, rather than serialised again and patched: serialisers choose another prefix when a file gives one namespace two. New elements take the prefix the file uses.

## When the text cannot be kept

The editor's own text is saved, and the bar says that something was lost if the file had comments, references that resolve to nothing, or anything else the editor leaves out.

## Encoding

The server reads and writes files as UTF-8. A declaration of another encoding is harmless while every character is ASCII, so it is left until a save writes one that is not. Characters already lost in reading cannot be put back: the check reports them, and touch-up is refused rather than writing the loss to the file.

## Real defects stay reported

Two reference models have one: an edge that names no element, and references to a message that is not in the file. The check reports them; the viewer draws the rest.

## The reference models are copied

Reading them from a clone would leave CI without them. They are copied unchanged, line ends included, with their source, commit and licence. A small file of our own holds the same habits, so a failure can be read without going through a large diagram.
