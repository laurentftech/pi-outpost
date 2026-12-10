## Why

Asked for a Word document "in the default template", the agent passes the path of the template the
operator configured as `docx.template` to `docx_create`. That file sits beside the configuration,
outside the workspace, so `readSource` refuses it: the agent cannot use the template the
administrator chose for everyone. pi-outpost refuses it, not MXC. The refusal is right for a path
the model names, but nothing else lets the agent use that template. `docx.template` only feeds the
viewer's export.

Word is also behind PowerPoint here. `pptx_create` and `pptx_layouts` already build on a built-in
Office theme when no template is named, but `docx_create` requires a template. A built-in Word style
exists (`office/src/defaultWordTemplate.ts`), but only the Open WebUI tools use it. And PowerPoint
has no configurable house template at all.

## What Changes

- `docx_create` and `docx_styles` accept no template: `template_path` (resp. `path`) becomes
  optional, and an absent or blank value means *the default template*.
- The default template is, in order: the operator's configured template (`docx.template`), else
  the built-in Word style. The server reads the configured file itself, without confining it to
  the workspace, because its path comes from configuration and not from the model. A configured
  template that is missing or unusable is an error naming the setting. It never falls back silently
  to the built-in style.
- New optional `pptx.template` setting, with the same fallback order for `pptx_create` and
  `pptx_layouts`: the configured template, else the built-in Office theme (today's behaviour).
- Every answer names the template it used: the configured file by its base name and setting, or
  the built-in style or theme. A document on the stock style is never mistaken for one in the house
  style.
- The tool descriptions say what an omitted template means in this installation (naming the
  configured file when there is one), so the model omits the path instead of searching for the file.
- The `docx-from-template` skill gains a "When the user gives you no template" section, mirroring
  `pptx-from-template`: omit the template, never go looking for one. Both skills say that the
  default may be the organisation's own template.
- A template or example the user gives (with @ or by name) comes first: it is the `template_path`,
  and the agent also reads it with the extractor to follow its structure. The default applies only
  when the user gave none, or asks for the default. Tool descriptions and both skills say so, and
  "never go looking for a template" is scoped to files the agent finds itself.
- A template path the model names is confined exactly as before. The template's folder is **not**
  added to the sandbox's read exceptions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `docx-templates`: `docx_styles` and `docx_create` work without a named template, on the
  configured or built-in default, and say which they used. A Word example the user gives comes
  before the default.
- `pptx-presentations`: the default `pptx_create` / `pptx_layouts` template is the configured
  `pptx.template` when set, and the answer names it. An example deck the user gives comes before
  the default. The built-in fallback is written into the spec
  for the first time.
- `config`: `docx.template` becomes the agent's default Word template too. `pptx.template` is
  added.

## Impact

- Code: `server/src/wordTools.ts`, `server/src/presentationTools.ts` (shared default-template
  resolution), `server/src/sandbox.ts` and `server/src/piOutpostTools.ts` (pass the configured
  templates), `server/src/index.ts` (wiring from config), `server/src/config.ts` (`pptx.template`).
- Skills: `skills/docx-from-template/SKILL.md`, `skills/pptx-from-template/SKILL.md`.
- Tests: `server/test/wordTools*.test.ts`, presentation tool tests, `server/test/config.test.ts`,
  sandbox refusal tests (named out-of-workspace path still refused), and a new opt-in live e2e suite
  on Mistral Large 4 (`e2e/live-agent.config.ts`, needs `MISTRAL_API_KEY`, not run in CI).
- Documentation: `docs/how-to.md` (Word and PowerPoint template sections),
  `docs/configuration.md` (`docx.template`, `pptx.template`), `CHANGELOG.md`.
- No protocol or UI change. The viewer export keeps using `docx.template` as it does today.
