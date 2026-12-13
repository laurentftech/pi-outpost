# Design

## Context

The Office tools are built in three places, all running in a pi-outpost process and not in a
confined child:

- `createSandboxedTools` (`server/src/sandbox.ts`). The model's `path` is checked by `scopeToRoot`,
  and every other path argument by `readSource`, against the workspace plus its read exceptions.
- The unsandboxed embedded session (`server/src/index.ts`).
- `createPiOutpostTools` (`server/src/piOutpostTools.ts`), loaded into an RPC child. That child is
  never sandboxed (refused at config load), and its settings arrive as JSON in `PI_OUTPOST_TOOLS`.

`readTemplateSource` (`presentationTools.ts`) already handles PowerPoint: an absent or blank
argument means the built-in theme, whose bytes skip `readSource`. Word has no equivalent:
`docx_create` calls `readSource` on a required `template_path`. `docx.template` is in `config.docx`
and is only read by the export route in `index.ts`. `scopeToRoot` already lets an absent or empty
`path` through, which is how `pptx_layouts` with no `path` works today.

## Goals / Non-Goals

**Goals:**
- One resolution rule for "no template" shared by the four tools: configured, then built-in.
- No new readable zone for the model. Only the one configured file becomes readable, and only
  through the default.

**Non-Goals:**
- A list of templates by name (the Open WebUI tools have one through `templatesDir`). Several house
  templates can be a later change.
- Using `pptx.template` in the viewer or poster exports.
- `docx_update` and `docx_restyle`. Restyle names a target template on purpose. A default restyle
  target can come later if asked for.

## Decisions

**1. A default-template source in the tool options, not a sandbox exception.**
The options of each tool family gain an optional `defaultTemplate: { path: string; setting:
"docx.template" | "pptx.template" }`. When the argument is absent or blank, the tool reads that
file directly. It uses an `fs.stat` + bounded read under the family's `maxBytes`, with the same
missing / not-a-file / too-large outcomes as `readSource`, but no zone check. Without
`defaultTemplate`, the tool uses the built-in bytes (`defaultTemplateBytes`,
`defaultWordTemplateBytes`).
*Alternative rejected*: adding the configured file or its folder to `readExceptions`. That would
let `read`, the extractors, and even `bash` paths that consult the exceptions open the folder.
It would also make "the template's absolute path, named by the model" acceptable, which the specs
forbid. The configured path never goes through `scopeToRoot`, because the model never supplies it.

**2. Generalise `readTemplateSource` instead of duplicating it.**
It becomes `readTemplateSource(target, options, maxBytes, kind)`, which returns `{ bytes, label }`.
`kind` selects the built-in bytes and name. The label is `` `house.dotx` (the configured template,
docx.template) ``, the built-in name, or the named path as today. The Word tools import it the way
they already import `readSource` from `presentationTools.ts`.

**3. Fail on a broken configured template. Never fall back.**
An operator who configured a template wants documents in it. A silent fallback to the built-in
style gives a document that looks finished and is wrong. The error is the same as for a named
template, prefixed with the setting (`docx.template ("house.dotx"): …`).

**4. Descriptions are built from the options.**
`docx_create` / `docx_styles` / `pptx_create` / `pptx_layouts` add one sentence to their
description: "Omit template_path to use `house.dotx`, this installation's template." or
"Omit template_path to use the built-in Word style." Only `path.basename` appears. The protocol
already exposes that much (`docxTemplate` in the session snapshot), and the folder stays private.
`template_path` becomes `Type.Optional` on `docx_create`. `docx_styles`'s `path` becomes optional
like `pptx_layouts`'s.

**4b. The user's file comes first, and the wording carries it.**
The precedence (a template or example the user gave, then the configured default, then the built-in
one) is an agent behaviour, not something the server can enforce. The server cannot tell an omitted
argument from one the model "forgot" while an @-mentioned example sat in the prompt. So it is
written where the model reads it. The description sentence of decision 4 becomes "If the user gave
a template or an example document, pass it as template_path. Otherwise omit it to use `house.dotx`,
this installation's template." Both skills gain the same order, plus "read an example with the
extractor and follow its structure, without copying its text". Their "never go looking for a
template" is reworded to cover only files the agent finds itself. The live agent check (task 7.1) is
the proof. A unit test can only pin the wording.

**4c. Agent behaviour is proven by a live e2e suite on Mistral Large 4.**
A separate Playwright config, opt-in on `MISTRAL_API_KEY`, because the main e2e setup removes every
real provider key on purpose and CI must not spend a paid model. It drives the browser (the @-mention
is a UI path) and asserts on the session transcript and the written files: what the model called,
with which `template_path`, and what came out. Mistral Large 4 is the target the deployment uses. A
failure there is a wording defect to fix, not a flaky test to retry.
*Alternative rejected*: having the server substitute an @-mentioned file when `template_path` is
omitted. That is a guess about intent ("like this example" may be about content only). It would also
make the omitted argument mean different things in different turns.

**5. Wiring.**
`createSandboxedTools` takes the two configured paths, next to `docxMaxBytes` / `pptxMaxBytes`.
The unsandboxed branch of `index.ts` passes them the same way. `PiOutpostToolsSettings` gains
`docxTemplate?` / `pptxTemplate?` (absolute paths, validated as strings when present), so an RPC
child behaves the same.

**6. Config.**
`PptxConfig.template?: string`, parsed like `docx.template`: a non-empty string, resolved against
the configuration file. It is not part of the `pptx.* → office.*` deprecation loop. That loop only
covers the four renderer keys, and the test pins that `pptx.template` raises no warning.

## Risks / Trade-offs

- [The configured file is read by a process that otherwise only reads inside the sandbox] → Only
  that one operator-chosen path, at the moment of the call, with the same size ceiling and parser
  as any template. Nothing from it is written back unless the model asks for a document, and the
  output lands in the writable zone like any other.
- [The model still passes the absolute configured path it saw elsewhere, e.g. in the docs or a
  previous refusal] → The description and the skill say to omit it. The refusal message for a
  template path outside the sandbox gains a hint: "omit template_path to use the default template".
  The live agent scenario checks the behaviour.
- [A `.docx` configured as `docx.template` brings its own body] → Same as today when named: the
  sample body is dropped unless `keep` asks otherwise.

## Migration Plan

Additive. Existing calls that name a template behave as before. Calls that omitted `template_path`
on `pptx_create` behave as before unless the operator sets `pptx.template`. `docx_create` without
`template_path` used to be a schema error and now succeeds. Rollback is removing the settings.
