## ADDED Requirements

### Requirement: PresentationToolsHaveADefaultTemplate

`pptx_create` and `pptx_layouts` SHALL work with no template named: an absent, empty or blank
template argument SHALL mean the default template. The default SHALL be the operator's configured
PowerPoint template (`pptx.template`) when one is configured, and otherwise the built-in Office theme.

#### Scenario: NoTemplateAndNoneConfiguredUsesTheBuiltInTheme
- **GIVEN** no `pptx.template` is configured
- **WHEN** `pptx_create` is called without `template_path`, and again with `template_path: ""`
- **THEN** both calls write a deck on the built-in Office theme, and each answer says so

#### Scenario: NoTemplateUsesTheConfiguredOne
- **GIVEN** `pptx.template` names a template with a layout called `Agenda`
- **WHEN** `pptx_layouts` is called without `path`, then `pptx_create` without `template_path` and a slide naming `Agenda`
- **THEN** the listing includes `Agenda`, the slide is built on it, and both answers name the template by its file name as the configured one

#### Scenario: AskedForTheDefaultDeckWithNothingConfiguredTheAgentUsesTheBuiltInTheme
- **GIVEN** a sandboxed session with no `pptx.template`
- **WHEN** the user asks for a short deck "on the default template"
- **THEN** the agent calls `pptx_create` without a template path and searches no file for a template, the deck is on the built-in Office theme, and the answer says so

### Requirement: TheConfiguredPresentationTemplateIsReadOutsideTheWorkspace

The configured PowerPoint template SHALL be usable wherever it lies, also when that is outside every
zone the sandbox lets the agent read. This SHALL NOT widen what the agent can name: a template path
the model gives SHALL be confined as before, also when it is the configured template's own path.

#### Scenario: AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed
- **GIVEN** a sandboxed session and `pptx.template` naming a file outside the workspace and outside every read exception
- **WHEN** `pptx_create` is called without `template_path`
- **THEN** the deck is built on that template

#### Scenario: NamingTheConfiguredPresentationPathIsStillRefused
- **GIVEN** the same session and configuration
- **WHEN** `pptx_create` or `pptx_layouts` is called with the configured template's absolute path
- **THEN** the call is refused as outside the sandbox

### Requirement: AnUnusableConfiguredPresentationTemplateIsReported

When the configured PowerPoint template is missing, larger than the presentation size limit, or not
a usable template, a call that relies on the default SHALL fail with the reason and name the
`pptx.template` setting. It SHALL NOT fall back to the built-in theme.

#### Scenario: AMissingConfiguredPresentationTemplateIsNotReplacedSilently
- **GIVEN** `pptx.template` names a file that does not exist
- **WHEN** `pptx_create` is called without `template_path`
- **THEN** the call fails naming `pptx.template`, and no deck is written

### Requirement: AUserGivenExampleDeckComesBeforeTheDefault

A PowerPoint file the user gives (mentioned with @ or by name) SHALL be the template the deck is
built on, ahead of the default. The presentation skill SHALL tell the agent to also read such an
example with `pptx_extract` and follow its sequence of slides without copying its text, and SHALL
not count it as a template the agent went looking for.

#### Scenario: AnAtMentionedExampleDeckIsUsedInsteadOfTheDefault
- **GIVEN** a sandboxed session with `pptx.template` configured, and `exemple.pptx` in the workspace
- **WHEN** the user asks for a deck "like @exemple.pptx"
- **THEN** the agent reads `exemple.pptx` with `pptx_extract`, and calls `pptx_create` with `template_path` naming `exemple.pptx`, never without a template path

#### Scenario: AnAtMentionedExampleDeckIsUsedWithNothingConfigured
- **GIVEN** a sandboxed session with no `pptx.template`, and `exemple.pptx` in the workspace
- **WHEN** the user asks for a deck "like @exemple.pptx"
- **THEN** the agent reads `exemple.pptx` with `pptx_extract`, calls `pptx_create` with `template_path` naming it, and the deck is built on the example's layouts, not the built-in theme

#### Scenario: ThePresentationDescriptionPutsTheUsersFileFirst
- **GIVEN** `pptx.template` is configured
- **WHEN** the agent's tools are listed
- **THEN** the `pptx_create` description says a template or example the user gave is used as `template_path`, and the default only when there is none

### Requirement: PresentationToolsSayWhichDefaultTheyUse

The descriptions of `pptx_create` and `pptx_layouts` SHALL say what an omitted template means in
this installation: the configured template by its file name, or the built-in Office theme. They
SHALL NOT disclose the configured template's directory.

#### Scenario: TheDescriptionNamesTheConfiguredPresentationTemplate
- **GIVEN** `pptx.template` names `/srv/config/templates/house.potx`
- **WHEN** the agent's tools are listed
- **THEN** the `pptx_create` description says that omitting `template_path` uses `house.potx`, and does not contain `/srv/config/templates`
