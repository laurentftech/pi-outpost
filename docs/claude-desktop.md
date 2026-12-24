# Plannings in Claude Desktop

Ask Claude for a project planning — tasks, activities, milestones, what depends on what — and it is
drawn in the conversation as an interactive timeline. Change it by asking; click an item in the
timeline and ask to change "it". Every planning is a file in a folder you choose, and every earlier
version is kept.

Nothing leaves your computer for this: no account, no server, no network. Claude itself still
reads the conversation, as it does for anything you ask.

It works in Claude Desktop, on macOS and Windows, including on the free plan.

## Install it

1. Download **[pi-outpost-plannings.mcpb](https://github.com/laurentftech/pi-outpost/releases/latest/download/pi-outpost-plannings.mcpb)**
   (from the latest [release](https://github.com/laurentftech/pi-outpost/releases/latest)).
2. Double-click it. Claude Desktop opens and offers to install **Plannings (pi-outpost)**.
3. Under **Plannings folder**, click the field and choose a folder — or create one, for example
   *Documents › Plannings*. There is no default: the folder is yours to pick.
4. Click **Install**, then make sure the extension is enabled.

To use another folder later: *Settings › Extensions › Plannings (pi-outpost) › Configure*.

## What to ask

Write as you would to a person, in your own language:

- *"Make me a planning for redoing the kitchen: demolition in March, plumbing and electricity in
  April, the kitchen fitted in May, and a milestone when the worktop is delivered."*
- *"Show me the kitchen planning."*
- *"Move the worktop delivery a week later, and everything that depends on it."*
- *"Show me what changed since the first version."*
- *"What plannings do I have?"* — the folder is drawn as a list; click a planning to open its
  timeline, and *← All plannings* to come back.

In the timeline:
- **Click a task or a milestone** to see its details, then ask *"move it two weeks later"*: Claude
  knows what you selected. Click it again to unselect.
- **Week, month, quarter** change the scale; **Full screen** gives it the whole window.
- **⤓ Download SVG** saves the picture of the timeline. If Claude Desktop does not download it
  itself, it is saved in your plannings folder, and the timeline says so.
- **Copy SVG markup** copies the picture as text, for a tool that accepts SVG.

## Where your plannings are

In the folder you chose:

```
Plannings/
  Kitchen.planning.json      ← the planning, as it is now
  timeline-Kitchen.svg       ← a picture you saved
  .history/                  ← every earlier version (hidden)
```

- Each planning is **one file**, named after its title. You can copy it, back it up or send it.
  Its contents are readable text.
- Every version is kept in the hidden `.history` folder beside it. Claude uses it to show what
  changed; you do not need to touch it.
- If you edit a planning file yourself and make a mistake, Claude tells you what is wrong, and the
  next change starts again from the last correct version. What you wrote is kept in the history.
- You can **rename** a planning file: its history follows it.
- A planning file **put in the folder** — one sent to you, or saved by pi-outpost — is picked up
  as a planning of its own.
- If you delete a planning file, the planning disappears from the list; its history stays until
  you delete `.history` too.

## Remove it

*Settings › Extensions › Plannings (pi-outpost) › Uninstall*. Your plannings folder is not touched:
delete it yourself if you no longer want it.

## If something does not work

- **Claude does not seem to know about plannings.** Check that the extension is enabled under
  *Settings › Extensions*, then start a new conversation.
- **"No planning …"** — ask Claude to list your plannings first; it then uses the right one.

## Posters

A second extension, **Posters (pi-outpost)**, lets Claude make posters, worksheets and slides that
you then touch up yourself, in the conversation: correct a word, move a pictogram, change a colour.
Then export the poster to **PDF** or **Word**, to print it, or to **PowerPoint**, to show it. Claude starts
from your version when you ask it for more changes. It installs on its own, beside the plannings
or without them, and also works on the free plan.

### Install it

1. Download **[pi-outpost-posters.mcpb](https://github.com/laurentftech/pi-outpost/releases/latest/download/pi-outpost-posters.mcpb)**
   (from the latest [release](https://github.com/laurentftech/pi-outpost/releases/latest)).
2. Double-click it, and Claude Desktop offers to install **Posters (pi-outpost)**.
3. Under **Posters folder**, choose a folder, for example *Documents › Posters*. It may be the
   same folder as your plannings.
4. Click **Install**, then make sure the extension is enabled.

### What to ask

- *"Make me an A4 poster of our class rules, with pictograms."*
- *"A slide about the water cycle, to show in class."* (a 16:9 slide)
- *"Show me my poster on prepositions."*
- *"Make the title bigger and add a rule about tidying up."* (Claude reads your touch-ups first)
- *"Rename this poster 'Menu du jour'."* (its file in your folder is renamed too)
- *"A menu poster with four frames for my pictures, and draw a door in one corner."* Claude lays
  out empty frames, which you fill in the editor. It can draw simple illustrations.
- *"Show me my pictures"*, then *"Put them all around my poster."* See the next section.

### Your own pictures

A picture attached to the conversation never reaches the extension: Claude sees it, and cannot pass
it on. Give your pictures to the extension instead, and Claude places them itself, in a new poster
or in one you have already finished:

1. Ask *"show me my pictures"*. Claude also does it by itself when you attach pictures for a poster.
2. **Drop your pictures on the card**, several at once, or click **Add pictures…**. Each is shrunk to
   1200 pixels on its longest side and kept in the `Images` folder, shared by all your posters.
3. Ask for what you want: *"put them all around the poster"*, *"use the rose as a pattern in the
   background"*. If the poster is open in the editor, save it first: Claude does not see unsaved
   changes.

You can also copy pictures into `Images` from the Finder or the Explorer: PNG, JPEG, GIF and WebP, up
to 20 MB each. Show the card once if Claude says one is too large: the card prepares a smaller copy
and leaves your file as it is.

To remove pictures, click them on the card, then **Remove…**. They are erased from your computer, for
good. Posters already using them keep them. Claude cannot erase any.

In a border, Claude may draw a repeated picture as a pattern of the poster's style, which keeps the
file small. Such repeats cannot be replaced one by one in the editor: ask Claude to change them.

### In the editor

- **Double-click a text** to correct it; it rewraps in its box. Click elsewhere when done.
- **Click an element, then drag it** to move it. **Format** opens the colours, fonts and sizes of
  the selected element, starting from what it is drawn with. Sizes are in pixels; line spacing is
  a multiple of the text's size, as in a word processor (1.5 for one and a half lines).
- **Your pictures:** double-click an empty frame, or any picture, and choose a file from your
  computer; or drag a picture file from the Finder or the Explorer onto the page. **Insert ▾ ›
  Picture…** does the same, into the selected frame or in the middle of the page. Pictures are
  shrunk to 1200 pixels on their longest side and kept inside the poster file; a frame loses its
  dashed border once filled.
- **Insert ▾ › My pictures…** opens the pictures of your `Images` folder over the page: add some,
  remove some, or click one, then **Put on the page**. It goes into the picture you had selected, if any.
- **Copy and paste** (⌘C and ⌘V, Ctrl+C and Ctrl+V on Windows): click the page first. Text copied
  from Word becomes a text box with its font, size, colours, bold, italic and underline. While you
  are correcting a text, it goes in at the cursor instead, at that text's size and colour. A picture
  goes into the selected frame if it is empty, else onto the page. Copy pictures one at a time:
  those inside a copied Word passage do not come along. An element of the poster can be copied too.
- **OpenDyslexic** is in Format's font list. As with any font, it must be installed on the computer
  that shows the poster; the editor tells you when a pasted font is not. The PDF, Word
  and PowerPoint exports are pictures, so they keep the look anywhere; the web page needs the font
  where it is opened.
- **Insert ▾** also adds a **text box** (type straight away) or a **shape**: rectangle, rounded
  rectangle, ellipse, triangle, arrow, line, star, speech bubble. With a shape selected,
  **Format › Shape** sets its fill, its line and the line's width. **Double-click a shape** to
  write in it; Format's text fields style that text. A selected speech bubble shows a **yellow
  handle** at the tip of its tail: drag it to point the tail anywhere.
- Pictures, shapes and text boxes **move** with the mouse and **resize** from their handles;
  pictures keep their proportions. A drawing Claude made is moved and resized as one piece.
- **↶ ↷** undo and redo. **− Fit +** zoom; scroll with two fingers to move around the page, which
  always stays in view.
- **💾 Save** (the first button) is disabled until you make a change, then keeps your version: Claude starts from it. If Claude changed the poster in the meantime,
  the save is refused and says so, rather than overwriting either version.
- **Export ▾** offers four files. **PDF** is a page the size of the poster, to print or send.
  **Word** is an A4 (or A3) page with narrow margins, to print. **PowerPoint** is a 16:9 slide.
  These three carry the poster **as a picture**: correct the texts in the editor, then export again.
  The file is downloaded, and also kept beside the poster in your folder. **Web page** gives the
  page itself, to print from a browser.
- **Full screen** gives the editor the whole window, with the Format panel open.

When Claude reads a poster you added pictures to, it sees each picture as a short marker, not the
picture itself, and keeps it when it changes the poster. Ask it to look at the pictures ("look at
the pictures in my poster") and it reads them as images too. A poster may hold up to 8 MB, about thirty
pictures.

### Where your posters are

```
Posters/
  Class rules.poster.html   ← the poster: opens and prints in any browser
  Class rules.docx          ← a Word export; a second one is "Class rules (2).docx"
  Images/                   ← your own pictures, for every poster
  .posters/                 ← every earlier version (hidden)
```

An export never replaces an earlier one, in case you added things to it in Word or PowerPoint.

**A poster from elsewhere**, made in pi-outpost or sent by a colleague: put its `.poster.html` file
in this folder and ask Claude to show it. It opens in the editor with its pictures, and keeps its
name. Correct it in the editor from then on: a change made to the file in another program is
replaced by the next save. A file you rename yourself is taken for a new poster; ask Claude to
rename it instead.

If the editor ever stays invisible under Claude's answer, turn on **Debug log** under
*Settings › Extensions › Posters (pi-outpost) › Configure*: the extension then writes what Claude
Desktop asked of it to `.posters/debug.log` in your folder.

---

For developers: the server is `mcp/` in this repository, an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps)
server over stdio. `npm run pack --workspace @pi-outpost/mcp-apps` builds `mcp/dist/pi-outpost-plannings.mcpb` and
`mcp/dist/pi-outpost-posters.mcpb`, and `npm run test:bundle --workspace @pi-outpost/mcp-apps` starts both
packed servers over stdio. The posters editor, format, guide and PDF/Word/PowerPoint export are
`posters/` (`@pi-outpost/posters`), shared with pi-outpost and the Open WebUI server. It shares
its planning gate, update operations, guide and tool descriptions with the
[Open WebUI server](openwebui.md), through `apps-core/`.
