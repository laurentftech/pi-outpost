# Design

## One touch-up, two editors

`useTouchUp` holds what does not depend on the format: where the touch-up happens, the file it started from, the bar, the modification-time guard, restarting on a file saved elsewhere, Escape and the question before dropping edits. Each block supplies an editor (`undo`, `redo`, `removeBends`, `markClean`), the text to save and its words. draw.io adds its wire style. A copy in `BpmnBlock` would have drifted.

## The library's whole modeller

The touch-up first left out the palette, the type menu, copy and paste and search. Without them a step could not be added anywhere in the application, so the editor is now `bpmn-js`'s `Modeler` as it comes. It stays a chunk of its own, loaded when a touch-up begins.

`bpmn-js-properties-panel` was not taken: it brings an expression editor and several packages for fields mostly tied to one engine. `BpmnDetails` edits the few that plain BPMN has and the drawing hides. Each field is written when it is left, as one step of the library's undo history; what is typed and not yet written already counts as unsaved. Messages, signals, errors and escalations are referred to by name, and one name is one object in the file.

Escape ends one thing at a time: a field, the type menu, the search, a name being typed, a tool or drag, then the touch-up.

## Inside a shadow root

The widget's shadow root does not see the stylesheets that lazy chunks add to the page, and ignores `@font-face`. `bpmnStyles` adopts the library's stylesheets into whichever root the diagram is in, and registers the icon font from its bytes, which no content security policy of the host blocks.

The library also asks the document what is under the pointer, and gets the widget's host. Two methods are replaced there: the one that finds the shape a drag starts over, and the closing of the menu, which took a click in the menu for one outside it. A third is replaced everywhere: menus are kept over the drawing, not merely in the window, where the application's bars cover them. All are private to the library, so `e2e/bpmn-editor.spec.ts` exercises each.

## Dark theme

`bpmn-js` can be given other default colours, but only when it is made: a change of theme would drop the edits, and the colours would go into the exported SVG. The theme is therefore a filter over the light drawing. Ink and fills are inverted, colours set in the file keep their hue, and the palette, pads and menus go through the same filter. Menus and tooltips are filtered from within, since a filter on what holds them would change where they are placed.

## Deletion

Deleting a step that had one arrow in and one out joins its neighbours. That is the library's rule, and it keeps a process connected.

## Saving keeps the file's text

`bpmn-js` writes the whole document again: comments are lost and the layout of every line changes. The document is therefore serialised once as it is opened and once as it is saved, and the difference between the two is applied to the original document. Tags whose attributes did not change are written back exactly. The result is used only if it reads back as the edited diagram; otherwise the editor's own text is saved, and the bar says so if the file had comments.

The order of shapes in the plane is the order they are drawn in, so a shape brought to the front moves in the file. The library also orders shapes its own way as it reads them, which is not an edit: only shapes whose place changed between the two serialisations move, and the check ignores that order.

Every save starts again from the text first opened. Using the last saved text with the first serialisation would compare two different documents.

## Remove bends

An arrow whose ends are level gets a straight line between them. Others are routed again by the library. Arrows that would come out the same, or with more bends, are left alone and do not enable the button.
