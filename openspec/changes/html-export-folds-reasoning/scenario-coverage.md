# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/html-export-folds-reasoning/` (1 scenario). With the change reverted, the unit test fails.

| Scenario | Status | Evidence |
| --- | --- | --- |
| ReasoningFoldsWithoutScript | covered | In the running app, `e2e/html-export-reasoning.spec.ts`, "ReasoningFoldsWithoutScript: …": a reply of reasoning and an answer from a fake reasoning model, exported with the header's button, saved under its `.html` name and opened from disk in a context with JavaScript disabled and offline. In the reply, the answer is visible, one `details.reasoning` has the summary "reasoning · 15 words" and `open === false` with its text hidden, and a click on the summary makes `open === true` and shows the text. `ui/src/export/conversationHtml.test.ts`, "ReasoningFoldsWithoutScript: …": the block is a closed `<details class="reasoning">` whose summary counts 4 words, holding the rendered Markdown, with the answer after it. |
