## What a probe established

`scripts/probes/agent-browser-cdp.mjs`, on macOS (Intel), Edge 159 and Chrome 159, both alike:

| Question | Answer |
| --- | --- |
| Driven without a library | Yes: JSON over `--remote-debugging-pipe`, about 60 lines |
| A port another process could take over | None: the pipe belongs to the server's process |
| Time to start | about 2 s, then under 1 s a screenshot |
| Buttons found by name, clicked, result read | Yes, through the accessibility tree |
| Errors of the page | Reported (`ReferenceError: …`) |
| A service of this machine reached by `fetch`, WebSocket, WebRTC or a popup | No |
| The internet, `file://` | No |
| Live view | `Page.startScreencast`: about 7 kB a frame, only when the page changes |

One finding shapes the design: **a popup is another target, and request interception does not see it.** Only the proxy stopped it.
Interception alone is therefore not the boundary.

**On Windows 11 (build 26300, not administrator)** the probe answers the same with Edge 159, with Chrome 159, and with a
Chromium 160 named by its path (Playwright's `chrome-headless-shell`), while the user's own Edge is open. A development server and its WebSocket work.

The application was run with the interface in the installed Edge and Chrome named by its path, and with the interface in Chrome.

Not established: a company policy that forbids remote debugging, Linux.

## What the spike taught

Branch `spike/agent-browser`, macOS, Edge, a real agent (gpt-oss-120b): it wrote a minesweeper, opened it, played, and later said what
the user had clicked. Code to throw away, but these are to keep:

- **A window held by the debugger freezes the page that opened it**, both sharing a thread. It is intercepted, released, then closed.
- **`alert` stops everything**, the live view included. It is closed at once, and its text told to the agent and shown to the user.
- **Games are made of `<div>`s**, which the accessibility tree does not show as controls. `DOMSnapshot` gives what listens to a click.
- **A model that is not told does not test, and says that it did.** The tools need a line in the prompt's list of tools, and a
  guideline: open the page before saying that it works. Even so, the same model claimed checks it had not made.
- **Models name actions their own way** (`contextmenu`). Known names are accepted.
- **What the user did must go with their next message.** Told only at the next use of a tool, the agent answered "do you see what I
  played?" with "no, I cannot see your screen": it does not look unless it knows that there is something to see.
- **Stop must also take back the session's approval**, or the agent may open the page again at once.
- **Every wait must end with the browser**: a `wait` step went on for five seconds after Stop.
- **The browser dies with the server, its profile does not** when the server is killed: old ones are to be removed at the next start.
  On Windows that is every stop from outside: a process ended there runs no exit handler. The folder's name holds the server's
  process, so that a server never removes the profile of another one still running.
- **The last interface connected is not the one in use.** At its start the server opens a tab in the default browser: Edge was driven
  for a user whose interface was in Chrome. The kind to follow is that of the client that accepts the question.
- **Paths are written the Windows way there**: `C:\…\page.html`, another case and `.\page.html` open; the standard
  `file:///C:/…` was refused as outside the project. It must be read as a URL, not by cutting `file://` off.

Measured: 2 to 4 s to open a page the first time, 0.2 s from the user's click to the new picture. On Windows, 1.4 to 1.9 s and
under 0.1 s; Stop closes the panel in 0.1 s and leaves neither process nor profile. Edge is 8 to 12 processes there, and opened
no window (every new visible window was watched, every 15 ms). Run through the interface, with a scripted model in place of an agent.

## What writing it taught

- **The first address, `project.invalid`, is no safe origin** for a page: `crypto.subtle`, workers' modules and the like are missing there.
  A name under `.localhost` is one, and the browser resolves it to nothing but this machine; the proxy refuses it all the same.
- **The page changes hands as an event arrives, not as it is done.** Keys still in the queue took the page again after the user's
  message had given it back, and the agent waited five minutes.
- **The panel must not move when the page is taken over.** A button and a longer sentence appeared, the page shrank, and the second
  tap fell beside its target.
- **The browser speaks to its maker** by name, all day. Only refused addresses of this machine, or by number, are told to the agent
  from the proxy; the page's own requests by name are known from their interception.
- **An endless loop in the page** stops every answer: after a time without one, the browser is closed and the agent told why.

Not covered: a real agent on Windows (the model accounts at hand had no credit left); a company's managed Edge.

## Decisions

**The boundary is the proxy; interception serves files.** The browser is started with a proxy of its own as its only way out,
loopback included, and WebRTC held to it. That proxy knows one thing: the addresses the user accepted. Every new target is
attached before it runs, and a popup is closed and reported. Either mechanism failing leaves the other.

**No configuration is needed.** Without `browser.executable`, the choice is the kind of browser in which the user accepts the question (Edge or
Chrome, as its connection says) when it is installed on the server's machine; else the first found of Edge, Chrome, Chromium and
Brave. Firefox and Safari cannot be driven this way, so their users get one of those. It is always a separate process with an
empty profile: "the same browser" is the same program, never the user's window. The choice looks at what is installed, not at what
works: a browser that refuses is reported, as below.

**A file is served, never opened.** The page's address is made up (`http://project.localhost/…`), and the server answers for it with
the project's files through the same confinement as the file viewer. So `file://` is never needed, a link out of the project
fails, and a page's relative files work.

**The browser runs outside the agent's sandbox**, with the user's rights, because Chrome cannot start in ours. What makes this
acceptable: the page's code runs in the browser's own sandbox, the model gives no command line, no script and no path outside the
project, and the network is closed. There is no tool to run JavaScript: a page the agent wrote can hold what it needs.

**The internet stays closed, libraries come through npm.** Models like to load Tailwind or React from a CDN. Asking about each site
was considered and left out: an accepted site can receive what the page holds, and a company's machine often reaches no CDN, only
its own registry. A development server bundles what npm installed, and a plain page loads it from `node_modules`. The answer that
reports a refused script or stylesheet says so, or the model would try another CDN.

**Asked once per address, not per click.** A question per click would make the tool unusable and teach the user to accept without
reading. The dialog names the file or the address. "This time" lasts until the browser closes, "for the session" until the
session ends. The existing broker keeps its rules: no answer is a refusal, the first answer decides, only a client answers.

**A refusal lasts until the user speaks again**, and so does a Stop: the agent that asks at once is refused without a question.

**Only the session's own agent has a browser**, in the embedded runtime. A sub-agent's page would appear without the user having
asked for anything; `pi-outpost -p` has nobody to watch.

**`sandbox.grants` does not govern it.** That setting is about widening the sandbox; this one is `browser.enabled`.

**The panel can be hidden**, leaving a line above the message box; a phone starts with the line, since the page would cover the
conversation.

**pi-outpost's own address is never accepted**, nor is any port it listens on: the page would hold the interface that grants
rights to the agent.

**Three tools, loaded on demand** like the document tools, so a conversation without a page pays nothing:

- `browser_open`: a file or a local address, and a size of window. Asks.
- `browser_act`: a list of steps (`click`, `type`, `key`, `scroll`, `wait`, `resize`) run in order, stopping at the first that fails.
- `browser_look`: the page as text, with a screenshot if asked.

The first two answer with what `browser_look` gives as text. A list of steps rather than one call each: ten clicks on a grid would
otherwise be ten turns of the model.

**One hand on the page at a time.** The user's first click or key in the panel takes the page: a list of steps under way stops
there, and the agent's next steps wait. "Give back to the agent" ends it, and so does sending a message, since "look, when I click
there…" is an invitation to go on. Letting both act at once would make each one's clicks land on a page the other has just changed.

**What the user did is told by control, never by text.** The agent learns "the user clicked *case 7*, typed in *Name*". What is
typed can be a password: it is not reported nor logged, and a password field's value is masked in the page's text, whoever filled
it. Text typed in an ordinary field is on the page, so the agent can read it there; the panel says so.

**A model that reads no pictures gets the text**, and is told that no screenshot was taken. Canvas pages are opaque to it.

**The page's text is data.** It is given to the model as content of the page, marked as such: a page of a development server can
show what others wrote.

## Risks

- **A development server is a way out.** Once `localhost:5173` is accepted, the page can ask it anything it does, a proxy to the
  internet included. The dialog says that the page will be able to use that server.
- **A company may forbid remote debugging** in the Edge it manages (`RemoteDebuggingAllowed`). `browser.executable` then names
  another browser, such as a Chromium in the user's folder: it need not be the default one, and the interface stays in Edge. The
  server never moves to another browser by itself when one refuses, since that would step around a rule of the company's: it says
  which one refused and names the setting. A company may also forbid running such a program at all. To check on the office's
  Windows 11 before anything else is built.
- **Memory**: a browser is some 300 MB. One per session, closed after ten minutes without use.
