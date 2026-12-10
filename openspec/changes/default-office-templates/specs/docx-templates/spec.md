## ADDED Requirements

### Requirement: WordToolsHaveADefaultTemplate

`docx_create` and `docx_styles` SHALL work with no template named: an absent, empty or blank
template argument SHALL mean the default template. The default SHALL be the operator's configured
Word template (`docx.template`) when one is configured, and otherwise the built-in Word style.

#### Scenario: NoTemplateAndNoneConfiguredUsesTheBuiltInStyle
- **GIVEN** no `docx.template` is configured
- **WHEN** `docx_create` is called without `template_path`, and again with `template_path: ""`
- **THEN** both calls write a document in the built-in Word style, and each answer says so

#### Scenario: NoTemplateUsesTheConfiguredOne
- **GIVEN** `docx.template` names a template whose first-level heading style has the id `Titre1`
- **WHEN** `docx_create` is called without `template_path` and with `# Introduction`
- **THEN** that heading references `Titre1`, and the answer names the template by its file name as the configured one

#### Scenario: StylesOfTheDefaultTemplate
- **GIVEN** `docx.template` names a template with a cover page
- **WHEN** `docx_styles` is called without `path`
- **THEN** it describes that template, the cover page included, and names it as the configured one

### Requirement: TheConfiguredWordTemplateIsReadOutsideTheWorkspace

The configured Word template SHALL be usable wherever it lies, also when that is outside every zone
the sandbox lets the agent read. This SHALL NOT widen what the agent can name: a template path the
model gives SHALL be confined as before, also when it is the configured template's own path.

#### Scenario: AConfiguredTemplateOutsideTheWorkspaceIsUsed
- **GIVEN** a sandboxed session and `docx.template` naming a file outside the workspace and outside every read exception
- **WHEN** `docx_create` is called without `template_path`
- **THEN** the document is written from that template

#### Scenario: NamingTheConfiguredPathIsStillRefused
- **GIVEN** the same session and configuration
- **WHEN** `docx_create` or `docx_styles` is called with the configured template's absolute path
- **THEN** the call is refused as outside the sandbox, as any other path there would be

### Requirement: AnUnusableConfiguredWordTemplateIsReported

When the configured Word template is missing, larger than the Word size limit, or not a usable
template, a call that relies on the default SHALL fail with the reason and name the `docx.template`
setting. It SHALL NOT fall back to the built-in style.

#### Scenario: AMissingConfiguredTemplateIsNotReplacedSilently
- **GIVEN** `docx.template` names a file that does not exist
- **WHEN** `docx_create` is called without `template_path`
- **THEN** the call fails naming `docx.template`, and no document is written

#### Scenario: AnUnusableConfiguredTemplateGivesItsReason
- **GIVEN** `docx.template` names a macro-enabled or damaged file
- **WHEN** `docx_styles` is called without `path`
- **THEN** the call fails with the same reason a named template would get, and names `docx.template`

### Requirement: WordToolsSayWhichDefaultTheyUse

The descriptions of `docx_create` and `docx_styles` SHALL say that the template may be omitted and
what is used then in this installation: the configured template by its file name, or the built-in
Word style. They SHALL NOT disclose the configured template's directory.

#### Scenario: TheDescriptionNamesTheConfiguredTemplate
- **GIVEN** `docx.template` names `/srv/config/templates/house.dotx`
- **WHEN** the agent's tools are listed
- **THEN** the `docx_create` description says that omitting `template_path` uses `house.dotx`, and does not contain `/srv/config/templates`

#### Scenario: TheDescriptionNamesTheBuiltInStyle
- **GIVEN** no `docx.template`
- **WHEN** the agent's tools are listed
- **THEN** the `docx_create` description says that omitting `template_path` uses the built-in Word style

### Requirement: AUserGivenExampleComesBeforeTheDefault

A Word file the user gives (mentioned with @ or by name) SHALL be the template the document is
written from, ahead of the default. The Word skill SHALL tell the agent to also read such an example
with `docx_extract` and follow its structure without copying its text. The `docx_create` description
SHALL say the default applies only when the user gave no template or example.

#### Scenario: AnAtMentionedExampleIsUsedInsteadOfTheDefault
- **GIVEN** a sandboxed session with `docx.template` configured, and `exemple.docx` in the workspace
- **WHEN** the user asks for a report "like @exemple.docx"
- **THEN** the agent reads `exemple.docx` with `docx_extract`, and calls `docx_create` with `template_path` naming `exemple.docx`, never without a template path

#### Scenario: AnAtMentionedExampleIsUsedWithNothingConfigured
- **GIVEN** a sandboxed session with no `docx.template`, and `exemple.docx` in the workspace
- **WHEN** the user asks for a report "like @exemple.docx"
- **THEN** the agent reads `exemple.docx` with `docx_extract`, calls `docx_create` with `template_path` naming it, and the document carries the example's styles, not the built-in ones

#### Scenario: TheDescriptionPutsTheUsersFileFirst
- **GIVEN** `docx.template` is configured
- **WHEN** the agent's tools are listed
- **THEN** the `docx_create` description says a template or example the user gave is used as `template_path`, and the default only when there is none

### Requirement: SkillUsesTheDefaultWordTemplate

The Word skill SHALL tell the agent to omit the template when the user gave no template or example,
or asks for the default one. It SHALL tell the agent never to search the project or the machine for
a template itself, which does not apply to a file the user gave, and to say which template it used.

#### Scenario: AskedForTheDefaultTemplateTheAgentOmitsIt
- **GIVEN** a sandboxed session with `docx.template` configured outside the workspace
- **WHEN** the user asks for a short report "in the default template"
- **THEN** the agent calls `docx_create` without a template path, the document is written from the configured template, and no call was refused for a template path

#### Scenario: AskedForTheDefaultWithNothingConfiguredTheAgentUsesTheBuiltInStyle
- **GIVEN** a sandboxed session with no `docx.template`
- **WHEN** the user asks for a short report "in the default template"
- **THEN** the agent calls `docx_create` without a template path and searches no file for a template, the document is in the built-in Word style, and the answer says it is the built-in style
