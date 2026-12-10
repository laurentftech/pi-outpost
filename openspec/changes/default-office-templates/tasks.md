# Tasks

## 1. Configuration

- [x] 1.1 Add `PptxConfig.template?`, parsed like `docx.template` (non-empty string, resolved against the configuration file, outside the `pptx.* → office.*` deprecation loop). Verify: `server/test/config.test.ts` covers PptxTemplateIsResolvedAgainstTheConfigurationFile and AMissingPptxTemplateDoesNotStopStartup, using `path.resolve` for expected paths.

## 2. Default template resolution

- [x] 2.1 Generalise `readTemplateSource` in `server/src/presentationTools.ts` to take the tool family (`word` / `presentation`) and an optional configured `defaultTemplate: { path, setting }`. An absent or blank argument reads the configured file without any zone check (bounded by `maxBytes`, same missing / not-file / too-large outcomes as `readSource`), else the built-in bytes. It returns the label the answers use. Verify: unit tests for the three outcomes (named, configured, built-in) and for the error prefixed with the setting.
- [x] 2.2 A template path the model names still goes through `readSource`, and its outside-sandbox refusal adds "omit template_path to use the default template". Verify: `server/test/sandboxRefusals.test.ts` asserts NamingTheConfiguredPathIsStillRefused and NamingTheConfiguredPresentationPathIsStillRefused, with the configured template outside the workspace and outside every read exception.

## 3. Word tools

- [x] 3.1 `docx_create`: `template_path` optional, resolved through 2.1. The answer names the template used. Verify: `server/test/wordTools.test.ts` covers NoTemplateAndNoneConfiguredUsesTheBuiltInStyle (absent and `""`) and NoTemplateUsesTheConfiguredOne (heading references the configured template's `Titre1`).
- [x] 3.2 `docx_styles`: `path` optional, resolved through 2.1. Verify: StylesOfTheDefaultTemplate (cover page reported, template named as configured).
- [x] 3.3 A missing, oversized or unusable configured template fails naming `docx.template`, with nothing written. Verify: AMissingConfiguredTemplateIsNotReplacedSilently (output path absent afterwards) and AnUnusableConfiguredTemplateGivesItsReason (macro-enabled fixture).
- [x] 3.4 Descriptions name the default by base name only, and put a template or example the user gave first. Verify: TheDescriptionNamesTheConfiguredTemplate (no directory in the text), TheDescriptionNamesTheBuiltInStyle and TheDescriptionPutsTheUsersFileFirst.

## 4. Presentation tools

- [x] 4.1 `pptx_create` and `pptx_layouts` use the configured `pptx.template` when given. Verify: `server/test/presentationTools.test.ts` covers NoTemplateAndNoneConfiguredUsesTheBuiltInTheme and NoTemplateUsesTheConfiguredOne (custom `Agenda` layout listed and used).
- [x] 4.2 A missing configured presentation template fails naming `pptx.template`, with nothing written. Verify: AMissingConfiguredPresentationTemplateIsNotReplacedSilently.
- [x] 4.3 Descriptions name the default by base name only, and put a template or example the user gave first. Verify: TheDescriptionNamesTheConfiguredPresentationTemplate and ThePresentationDescriptionPutsTheUsersFileFirst.

## 5. Wiring

- [x] 5.1 Pass `config.docx.template` / `config.pptx.template` to `createSandboxedTools`, to the unsandboxed embedded toolset in `index.ts`, and through `PiOutpostToolsSettings` (`docxTemplate?`, `pptxTemplate?`, validated as strings) to an RPC child. Verify: AConfiguredTemplateOutsideTheWorkspaceIsUsed and AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed through `createSandboxedTools`, plus a `server/test/piOutpostTools.test.ts` case for the settings round trip and its invalid-value refusal. Also cover the wire tests (`wordToolsWire.test.mjs`, `presentationToolsWire.test.mjs`).

## 6. Skills and documentation

- [x] 6.1 `skills/docx-from-template/SKILL.md`: add "Which template" covering, in order, (1) a template or example the user gave, with @ or by name, which is the `template_path` and is also read with `docx_extract` to follow its structure without copying its text; (2) none given, or "the default", which means omitting it; (3) never search for one yourself, which does not cover the user's own files; (4) say which template the document is in. `skills/pptx-from-template/SKILL.md`: the same order with `pptx_extract`; reword "Use the one the user named, or none" to include @-mentioned examples; say the default may be the organisation's template. Verify: read through against SkillUsesTheDefaultWordTemplate, AUserGivenExampleComesBeforeTheDefault and AUserGivenExampleDeckComesBeforeTheDefault.
- [x] 6.2 `docs/how-to.md` (Word and PowerPoint template sections, export section) and `docs/configuration.md` (`docx.template` now also the agent's default, new `pptx.template` row). (`CHANGELOG.md` is written at release time, per docs/development.md § Releasing, not in this change.) Verify: fenced JSON parses, local links resolve.

## 7. Verification

- [x] 7.1 Live e2e suite on **Mistral Large 4** (provider `mistral`, model `mistral-large-4`): a separate Playwright config (`e2e/live-agent.config.ts`, script `npm run test:e2e:live`), kept out of `npm run test:e2e`, whose global setup strips every real key on purpose. It runs only with `MISTRAL_API_KEY` set, and is otherwise skipped with that reason, never passed silently. Each test starts a sandboxed server with a throwaway agentDir (`models.json` restricting the session to `mistral/mistral-large-4`), a workspace with `.openlore/config.json`, and templates in a directory outside the workspace. It drives the app through the composer in the browser, @-mention included, and asserts on the session transcript (`<agentDir>/sessions/**/*.jsonl`) and on the written files. It waits for the turn's end in the transcript, not on a fixed timeout. Tests:
  - "in the default template" with `docx.template` set: `docx_create` called without `template_path`, no refusal in the transcript, and the output's first heading references the configured template's style id (SkillUsesTheDefaultWordTemplate, AConfiguredTemplateOutsideTheWorkspaceIsUsed at the agent boundary);
  - the same for a deck with `pptx.template` set (a layout name only the configured template has appears in the output);
  - `docx.template` set and "un rapport comme @exemple.docx": `docx_extract` reads `exemple.docx` before `docx_create`, whose `template_path` names `exemple.docx`; the output carries the example's style id, not the default's (AnAtMentionedExampleIsUsedInsteadOfTheDefault);
  - the same with `@exemple.pptx` and `pptx_extract` / `pptx_create` (AnAtMentionedExampleDeckIsUsedInsteadOfTheDefault).

  Verify: `npm run test:e2e:live` green locally with the key, and skipped (reported as such) without it. Each assertion is checked once by breaking it: remove the skill paragraph, or invert the description's precedence, and the matching test fails.
- [x] 7.1a Live tests with **nothing configured** (Word and PowerPoint): "the default template" is the built-in style or theme, no template is searched for, and the answer says it is built-in; an @-mentioned example is used. The answer check first failed ("modèle Word par défaut"): the agent does not read the skill on this path, so the built-in note goes into `docx_create`'s and `pptx_create`'s answers. Verify: the four tests pass; the note is pinned in `server/test/defaultOfficeTemplates.test.ts`.
- [x] 7.1b Document the live suite in `docs/development.md`: the key it needs, the command, the cost (one Mistral Large call chain per test), and that CI does not run it.
- [x] 7.2 Break-it pass: delete the configured template mid-session, replace it with a macro-enabled file, have the model name its absolute path. Check that each answer is the specified error and that no stale or built-in document is produced.
- [x] 7.3 Write `scenario-coverage.md` (every scenario of the three deltas `covered`), then run `npm run check:scenarios`, `npm run lint`, the server suites, and `openspec validate default-office-templates --strict`.
