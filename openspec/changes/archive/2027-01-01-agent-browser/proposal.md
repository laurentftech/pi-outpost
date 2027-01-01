## Why

The agent writes web pages it cannot see. Asked for a minesweeper in HTML, it delivers code it has never run: the user opens the
page, finds what is wrong, and describes it back. The agent can already look at the PDF, Word and PowerPoint files it makes.

What is wanted is what Claude does when it tests an interface: it opens the page in a browser, clicks, reads what happened and
corrects itself, while the user watches and can stop it.

## What Changes

- The agent can open a page of the project in a browser it controls: an HTML file, or a development server running on this
  machine (`http://localhost:5173`).
- It sees the page as text (headings, buttons, fields, with a reference for each), as a screenshot when its model reads
  pictures, and always gets the page's errors and its blocked requests.
- It acts on the page: click, type, press a key, scroll, wait, change the size of the window.
- **The user is asked first**, in the dialog that already asks about the sandbox: this time, for the session, or no. Another
  address is another question.
- **The user watches**: a panel beside the conversation shows the page live, with what the agent does on it, and a Stop button.
- **The user can take the page over**: a click or a key in the panel goes to the page, and the agent waits until it is given
  back. It is told what the user clicked, not what they typed.
- The browser is the Edge, Chrome, Chromium or Brave already installed, without a window, with an empty profile thrown away at
  the end: none of the user's cookies, passwords or tabs. Nothing is downloaded and no dependency is added.
- The page has no network: it reaches the project's files or the address the user accepted, nothing else.

## Not in this change

- Web sites. A page's request to the internet is refused and reported, a library loaded from a CDN included: it is installed with
  npm, from the registry the project uses, and loaded from the project.
- Signing in anywhere, downloads, uploads, the clipboard, the camera, notifications.
- A rule that always allows it for a project.
- The RPC runtime.

## Impact

- New capability `agent-browser`. New in the server: the browser's process and protocol, its tools, its route for files; in the
  interface: the panel. `openBrowser.ts` gives the installed browsers, `sandboxGrantBroker.ts` asks, `egressProxy.ts` is the
  model for the browser's only way out.
- Protocol: a `browser` kind of grant request, and the panel's messages.
- Configuration, all optional: `browser.enabled`, `browser.executable`. Without them, the browser that shows the interface is
  used when it can be driven, else another installed one.
