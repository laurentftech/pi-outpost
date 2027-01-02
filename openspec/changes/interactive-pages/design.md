# Design

## The page lives in the call

A file would need a name, a place and a cleaning rule, and would appear in the project's git status. The argument is already
persisted, already sent to every browser of the session, and already part of its history.

## Two frames

A page may not reach the network, and a Content-Security-Policy inside the page does most of it. It does not stop the page
from taking its own frame to another address with data in the address. Only the policy of the *parent* does, by `frame-src`.
So the page sits in a second frame, inside one that is ours, holds no script, and says `frame-src 'none'`; a `srcdoc` frame
is not subject to that rule, and inherits the policy. Measured in Chromium 159: a link in the page reaches the server when
`frame-src 'none'` is removed, and nothing does when it is there.

A refused navigation still replaces the page by the browser's error. A link or a form is therefore held by our script before it
leaves, so that a reader's click does not lose the page; a page whose own script changes its address still loses itself.

Both frames have an opaque origin (`sandbox` without `allow-same-origin`), so neither reads the application's storage or page.

WebRTC is governed by no policy a browser applies today. Its constructors are removed before the page's scripts run: this
stops a careless page, not a determined one. Accepted, and documented: what such a page could send is what the model already
has, and the model can already reach the network by other tools where the user allows it.

## Formulas are drawn by the application

Models write LaTeX in a page's text, as they do in a reply, and it stayed raw (seen with Gemini 2.5 Flash). The application turns
it into MathML before the page is drawn, with the KaTeX it already has. Serving KaTeX to the page, as D3 is, would
also cover what a script writes, for 270 kB in each such page and a library the model must think of calling. What a script
writes is therefore left alone, and the tool says so.

## Refused before being shown

The server reads the page without running it: a load from the network, or a script that does not parse, fails the call with
its reason, while the agent can still mend it. What only running shows is reported by the page itself to the reader.
