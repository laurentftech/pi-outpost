## ADDED Requirements

### Requirement: DefaultOfficeTemplatesForTheAgent

The configured `docx.template` SHALL also be the agent's default Word template. The configuration
SHALL accept `pptx.template`, the agent's default PowerPoint template (`.potx` or `.pptx`), resolved
relative to the configuration file. An empty value SHALL be refused at load, a missing file SHALL be
reported when used and not at startup, and it SHALL NOT raise the `office` deprecation warning.

#### Scenario: PptxTemplateIsResolvedAgainstTheConfigurationFile
- **GIVEN** a configuration file in `dir` with `pptx.template: "templates/house.potx"`
- **WHEN** it is loaded
- **THEN** the PowerPoint template is `dir/templates/house.potx` resolved, no deprecation warning names it, and an empty `pptx.template` is refused naming the key

#### Scenario: AMissingPptxTemplateDoesNotStopStartup
- **GIVEN** `pptx.template` names a file that does not exist
- **WHEN** the configuration is loaded
- **THEN** loading succeeds
