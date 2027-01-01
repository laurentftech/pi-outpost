# Design

## `file.bpmn#id`

The address is the file and the element's id, as in the OMG's own references between files. Only `.bpmn` paths are split, since `#` is an ordinary character of a file's name. The id is data: it is looked up among the elements drawn, and never becomes a selector or a path.

The step travels as the landing place of a search hit does, through the file's read, and so works for a file already open.

## Standing out

The step is marked by a class, not by colours written into the diagram, so an exported SVG is the file's. It is thicker as well as blue. A diagram too large to read whole is moved to the step instead of being fitted. A step inside a collapsed sub-process is shown on that sub-process's plane.

## One step at a time

The step a link leads to and the one the reader clicks are the same thing, the step being read: one stands out, its details are shown, and a touch-up begins on it. A click does not move the drawing, as the step is under the pointer; a link may. Requirements linked to a step are not listed there: the table holds that link, and finding the tables of a project that lead to a diagram is a change of its own.

## A step that is gone

Nothing is drawn differently, so silence would pass for a link that worked. The viewer names the missing id.
