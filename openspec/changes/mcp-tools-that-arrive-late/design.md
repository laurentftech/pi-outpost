## Decisions

### Observe `agent.state.tools`

The SDK has no event for a tool being registered. It assigns `agent.state.tools` each time a tool is registered, hidden, activated or deactivated, so the embedded runtime wraps that accessor's setter on each session it binds.

- *Wrapping the MCP extension's `registerTool`* would use only documented API, but would miss an MCP adapter the user installed, which replaces pi's, and any other extension that registers a tool late.
- *Polling* would be late, and cost something in every idle project.

If the SDK stops exposing the accessor, the runtime leaves the session as it is and the wire tests fail.

The setter also runs once per request with nothing changed, so the list is compared. It is compared with the list at the previous assignment, not the last one told: a snapshot can be sent between two changes that cancel out, and only telling the list again corrects it. Changes within 50 ms are told once, and none for a session that has been replaced.

### A message of its own

`extensions_bound` also tells the interface that the extensions are done starting, which lets held prompts go: an MCP server connecting must not say that. A snapshot would close the file the user opened and reset their view.

### Add to the search's result, do not replace the search

A `tool_result` handler adds text. Pi's ranking, what it loads, and `details.loaded`, from which the server ages on-demand tools, are untouched. A copy of `tool_search` would have to follow each SDK release.

The match is deliberately simpler than pi's ranking: at least half of the query's significant words, in the tool's name or description. It only points to tools the model can already call, so a wrong match costs a line. Only tools a search can load, and MCP tools, are named, and at most eight.

The text is added after a search that loaded something too: with several tools, searching again for a loaded one loads lesser matches instead of answering "not found".

## Risks

- The workaround stays correct if pi changes its answer, but would then repeat it. It can go when pi#11921 is fixed.
