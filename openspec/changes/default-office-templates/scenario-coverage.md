# Scenario coverage — default-office-templates

Three capabilities: `docx-templates` (12 scenarios), `pptx-presentations` (8), `config` (2).

`server/test/defaultOfficeTemplates.test.ts` drives the tool definitions directly and, for the
sandbox scenarios, through `createSandboxedTools`. That is the toolset a deployment runs. In it,
the configured templates sit in a folder outside the workspace and outside every read exception.
The Word fixture's headings are `Titre1` and the built-in style's are `Heading1`. The configured
PowerPoint template has an "Agenda" layout that the built-in theme lacks. The output therefore
shows which template it was built on.

The agent-behaviour scenarios are covered by `e2e/live/default-office-templates.live.ts`:
Mistral Large 4 driving the running app through the browser. The suite asserts on the session
transcript and on the written files. All four tests passed on 2026-12-10 (`npm run test:e2e:live`, 3.5 min). The deck test on the default template also passed: `pptx_create` had no `template_path`, and the output has "Agenda".

## docx-templates

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| NoTemplateAndNoneConfiguredUsesTheBuiltInStyle | covered | `server/test/defaultOfficeTemplates.test.ts`, "NoTemplateAndNoneConfiguredUsesTheBuiltInStyle". Both the absent and the `""` template write a document. Each answer names the built-in style, and the heading is `Heading1`. |
| NoTemplateUsesTheConfiguredOne | covered | `server/test/defaultOfficeTemplates.test.ts`, "NoTemplateUsesTheConfiguredOne". The heading references `Titre1` and not `Heading1`. The answer names `house.dotx` as the configured template and never mentions its folder. |
| StylesOfTheDefaultTemplate | covered | `server/test/defaultOfficeTemplates.test.ts`, "StylesOfTheDefaultTemplate". `docx_styles` with no path says "Styles of `house.dotx` (this installation's template, docx.template)" and "Cover page: yes". |
| AConfiguredTemplateOutsideTheWorkspaceIsUsed | covered | `server/test/defaultOfficeTemplates.test.ts`, "AConfiguredTemplateOutsideTheWorkspaceIsUsed", through `createSandboxedTools`: the output has `Titre1`. Over the wire in `server/test/wordToolsWire.test.mjs`, "a report asked for in the default template…": a real server with `docx.template` in a temporary folder outside the workspace. |
| NamingTheConfiguredPathIsStillRefused | covered | `server/test/defaultOfficeTemplates.test.ts`, "NamingTheConfiguredPathIsStillRefused". The absolute path is refused as outside the sandbox, by `docx_create` (with the hint to omit `template_path`) and by `docx_styles`. Nothing is written. |
| AMissingConfiguredTemplateIsNotReplacedSilently | covered | `server/test/defaultOfficeTemplates.test.ts`, "AMissingConfiguredTemplateIsNotReplacedSilently". The error starts with `docx.template ("gone.dotx"):`, does not mention the folder, and the output file does not exist. Also checked against a file removed under a running toolset: "the configured template is read on every call…". |
| AnUnusableConfiguredTemplateGivesItsReason | covered | `server/test/defaultOfficeTemplates.test.ts`, "AnUnusableConfiguredTemplateGivesItsReason". A macro-enabled configured template is refused by `docx_styles` and by `docx_create`, with `docx.template ("macro.dotx")` and "macro-enabled". Nothing is written. |
| TheDescriptionNamesTheConfiguredTemplate | covered | `server/test/defaultOfficeTemplates.test.ts`, "TheDescriptionNamesTheConfiguredTemplate". In both tools' descriptions and parameter schemas, `house.dotx` is named and the folder is not. Also checked on an RPC child's tools in `server/test/piOutpostTools.test.ts`, "an RPC child's Word and presentation tools fall back on the configured templates". |
| TheDescriptionNamesTheBuiltInStyle | covered | `server/test/defaultOfficeTemplates.test.ts`, "TheDescriptionNamesTheBuiltInStyle". |
| TheDescriptionPutsTheUsersFileFirst | covered | `server/test/defaultOfficeTemplates.test.ts`, "TheDescriptionPutsTheUsersFileFirst". The sentence about the user's file comes before the fallback. Replacing the sentence with a bare "omit it" fails this test and the two other description tests. |
| AnAtMentionedExampleIsUsedInsteadOfTheDefault | covered | `e2e/live/default-office-templates.live.ts`, "asked for a report like an @-mentioned example…". Mistral Large 4 is driven through the composer, and `@exemple.docx` is picked from the file list. The transcript shows `docx_extract` on `exemple.docx` before `docx_create`, and every `template_path` ends in `exemple.docx`. The output uses `Heading1` (the example's heading style) and no `Titre1`, with `docx.template` configured. It passed on 2026-12-10. When the server ignores a named template, the test fails on the style assertion. It also passed with the tool description and the skill rules inverted: this model follows the @ example on its own, so the test proves the outcome, not that our wording produces it. The description wording itself is pinned by TheDescriptionPutsTheUsersFileFirst. |
| AskedForTheDefaultTemplateTheAgentOmitsIt | covered | `e2e/live/default-office-templates.live.ts`, "asked for a report in the default template…". Mistral Large 4 in a sandboxed server, with `docx.template` outside the workspace. The prompt asks for « le modèle par défaut ». Every `docx_create` call has a blank or absent `template_path`. No result says "outside the sandbox". `rapport.docx` exists and its headings are `Titre1`. It passed on 2026-12-10. In the transcript of the first run, the agent called `docx_styles` with no path, then `docx_create` without a template, then `docx_render`, and named `house.dotx` in its answer. |

## pptx-presentations

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| NoTemplateAndNoneConfiguredUsesTheBuiltInTheme | covered | `server/test/defaultOfficeTemplates.test.ts`, "NoTemplateAndNoneConfiguredUsesTheBuiltInTheme". Both the absent and the `""` template write a deck, and each answer names the built-in theme. The same test checks that the built-in theme refuses "Agenda". |
| NoTemplateUsesTheConfiguredOne | covered | `server/test/defaultOfficeTemplates.test.ts`, "NoTemplateUsesTheConfiguredOne". `pptx_layouts` with no path lists Agenda under "Layouts of `house.potx` (this installation's template, pptx.template)". `pptx_create` builds "Slide 1: Agenda", and the answer names the template. |
| AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed | covered | `server/test/defaultOfficeTemplates.test.ts`, "AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed", through `createSandboxedTools`: Slide 1 is on Agenda. Over the wire in `server/test/presentationToolsWire.test.mjs`, "a deck asked for on the default template…". |
| NamingTheConfiguredPresentationPathIsStillRefused | covered | `server/test/defaultOfficeTemplates.test.ts`, "NamingTheConfiguredPresentationPathIsStillRefused". The path is refused by `pptx_create` (with the hint) and by `pptx_layouts`, and nothing is written. |
| AMissingConfiguredPresentationTemplateIsNotReplacedSilently | covered | `server/test/defaultOfficeTemplates.test.ts`, "AMissingConfiguredPresentationTemplateIsNotReplacedSilently". The error starts with `pptx.template ("gone.potx"):` and no deck is written. |
| AnAtMentionedExampleDeckIsUsedInsteadOfTheDefault | covered | `e2e/live/default-office-templates.live.ts`, "asked for a deck like an @-mentioned example…". The transcript shows `pptx_extract` on `exemple.pptx` before `pptx_create`, whose `template_path` ends in `exemple.pptx`. With `pptx.template` configured, the deck's layouts do not include "Agenda". It passed on 2026-12-10. When the server ignores a named template, the test fails on that layout. The caveat about inverted wording is the same as for the Word example. |
| ThePresentationDescriptionPutsTheUsersFileFirst | covered | `server/test/defaultOfficeTemplates.test.ts`, "ThePresentationDescriptionPutsTheUsersFileFirst". |
| TheDescriptionNamesTheConfiguredPresentationTemplate | covered | `server/test/defaultOfficeTemplates.test.ts`, "TheDescriptionNamesTheConfiguredPresentationTemplate". The check covers `pptx_create` and `pptx_layouts`, descriptions and parameter schemas. |

## config

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| PptxTemplateIsResolvedAgainstTheConfigurationFile | covered | `server/test/config.test.ts`, "PptxTemplateIsResolvedAgainstTheConfigurationFile, and AMissingPptxTemplateDoesNotStopStartup". The path is resolved with `path.resolve`, no logged line names `pptx.template`, and a blank value is refused naming the key. |
| AMissingPptxTemplateDoesNotStopStartup | covered | Same test: the configured file does not exist, and loading succeeds. |
