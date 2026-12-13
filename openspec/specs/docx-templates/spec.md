# docx-templates Specification

## Purpose

Lets the agent write Word documents in the organisation's template — listing its styles, building a
document from it, updating an existing one, and restyling a document that has drifted from the
house style — and render the result through an office application so it can check what it wrote.

## Requirements

### Requirement: ListTemplateStyles

The system SHALL provide a `docx_styles` tool that, given a Word template (`.dotx`) or document
(`.docx`), reports the styles the written content will use and what the template holds of its own:
for each of heading 1–6, body text, list, quote, caption and code, the template style it maps to
(by name) and whether headings are numbered; the table styles; whether the template has a cover
page, headers or footers, and a table of contents; and the length of its sample body.

A file that is not a usable template — not an Office package, encrypted or a legacy binary file,
macro-enabled, damaged, or declaring a DOCTYPE — SHALL be refused with the reason.

#### Scenario: StylesAreReportedByRole
- **WHEN** `docx_styles` is called on a template whose headings are named `heading 1`…`heading 6` under localized ids
- **THEN** each heading level is reported with the template's own style id and name, and whether it is numbered

#### Scenario: TemplateFeaturesAreReported
- **GIVEN** a template with a cover page, a header, a footer and a table of contents
- **WHEN** it is read
- **THEN** all four are reported as present

#### Scenario: AnUnusableWordTemplateIsRefusedWithItsReason
- **WHEN** the file is encrypted, not a zip, not a Word document, macro-enabled or declares a DOCTYPE
- **THEN** the call fails with a message saying which

### Requirement: BuildADocumentFromATemplate

The system SHALL provide a `docx_create` tool that writes a new `.docx` from a template and
Markdown. The Markdown SHALL be mapped with the same mapping as the viewer's Word export, and the
result SHALL be placed into the template's package so that the template's styles, heading
numbering, section settings, headers, footers and theme apply to it.

Written paragraphs SHALL carry the template's styles, matched by style name. A style the content
needs and the template lacks SHALL be added to the document rather than replaced by another. The
content's list numbering SHALL coexist with the template's without renumbering either. Where the
style a heading takes is numbered by the template — through its own numbering, an inherited one, or a
numbering level linked to it — a number typed in front of the heading's text (`1. `, `2) `, `2.1 `,
with no more groups than the heading's level) SHALL be removed and reported in the result, so the
heading is not numbered twice.

The template's sample body SHALL NOT appear in the document, except its cover page and table of
contents when the call asks to keep them and the template has them. A kept table of contents SHALL
be set to update when the document is opened.

The output SHALL be a Word document (`.docx`) whatever the template was, SHALL be written only in
the writable zone, and SHALL replace an existing file only when asked to.

#### Scenario: ContentWearsTheTemplatesStyles
- **GIVEN** a template whose first-level heading style has the id `Titre1` and the name `heading 1`
- **WHEN** a document with `# Introduction` is created from it
- **THEN** that paragraph references `Titre1`, and the template's style definitions are the document's

#### Scenario: TypedHeadingNumbersAreRemoved
- **GIVEN** a template that numbers its first two heading levels and not its third
- **WHEN** a document with `# 1. Introduction`, `## 1.1 Scope`, `### 1.1.1 Detail` and `# 2024 results` is created from it
- **THEN** the first two headings read "Introduction" and "Scope", the third and fourth keep their text, and the result names the two headings changed

#### Scenario: HeadersFootersAndPageSetupAreKept
- **WHEN** a document is created from a template with a header, a footer and custom margins
- **THEN** the document's final section carries the template's header and footer references and margins

#### Scenario: SampleBodyIsDropped
- **GIVEN** a template whose body holds sample text
- **WHEN** a document is created from it without `keep`
- **THEN** none of the sample text is in the document, and parts reachable only from it are gone

#### Scenario: CoverAndTableOfContentsAreKeptOnRequest
- **GIVEN** a template with a cover page and a table of contents
- **WHEN** a document is created with `keep: ["cover", "toc"]`
- **THEN** both precede the content, and the document asks Word to update fields on open

#### Scenario: ListsImagesAndTablesSurviveTheGraft
- **WHEN** Markdown with an ordered list, a table and a referenced image is written into a template that has numbering of its own
- **THEN** the list is numbered, the template's numbering is unchanged, the table is present, and the image resolves to a part in the package

#### Scenario: ATemplateBecomesADocument
- **WHEN** a document is created from a `.dotx`
- **THEN** its main part is typed as a document, not a template

#### Scenario: AnExistingDocumentIsKeptUnlessOverwriteIsAsked
- **GIVEN** the output path exists
- **WHEN** `docx_create` is called without `overwrite`
- **THEN** the call fails and the file is unchanged

### Requirement: RenderADocumentForChecking

The system SHALL provide a `docx_render` tool that has an office application draw a Word document —
Word on Windows, LibreOffice or ONLYOFFICE Document Builder, chosen as for presentations — and
returns a picture of each page up to a limit, the page count, the heading bookmarks of the PDF, and
a check naming every body paragraph absent from the PDF's text. It MAY save the PDF in the writable
zone. Stopping the turn SHALL stop the conversion.

Word SHALL be opened read-only on a private copy and SHALL be told to quit only when no other
document is open in it.

#### Scenario: PagesHeadingsAndTextAreReported
- **WHEN** a document with two chapters is rendered
- **THEN** the result holds its page pictures, its page count, the two chapters as bookmarks, and a clean text check

#### Scenario: MissingTextIsNamed
- **GIVEN** a document with a paragraph that does not reach the PDF
- **WHEN** it is rendered
- **THEN** the text check names that paragraph

#### Scenario: WordIsDrivenWithoutDisturbingTheUser
- **WHEN** Word renders on Windows while the user has a document open in it
- **THEN** the rendering opens a read-only copy invisibly, closes it without saving, and leaves Word running

### Requirement: UpdateAnExistingDocument

The system SHALL provide a `docx_update` tool that changes an existing `.docx` by sections, each
edit naming its section by heading path: replace a section's body keeping its heading, insert a new
section after one, append at the end, or delete a section. A section SHALL run from its heading to
the next heading of the same or a higher level. Content SHALL be Markdown, mapped as for
`docx_create`, using the document's own styles and numbering, and a typed number is removed from a heading the
document numbers, as for `docx_create`.

A heading path that matches no heading or several SHALL be refused with the document's headings.
Everything outside the edited sections SHALL be left identical: its paragraphs unchanged in
`document.xml`, and every part the edits do not need to change — the new content's styles,
numbering, pictures and links need theirs — copied unchanged.

Edits SHALL be written as tracked changes attributed to pi-outpost unless the call asks otherwise.
An edit to a section holding revisions not yet accepted SHALL be refused. Content controls, fields
and comments removed with a section SHALL be counted in the result.

The result SHALL be written to the writable zone, and SHALL replace the original only when asked to.

#### Scenario: ASectionIsReplacedAndTheRestIsUntouched
- **GIVEN** a document with sections 1, 2 and 3
- **WHEN** section 2's body is replaced
- **THEN** section 2 holds the new content under its original heading, and every paragraph of sections 1 and 3, and every part the new content does not need, is byte-identical to the original

#### Scenario: EditsAreTrackedChangesByDefault
- **WHEN** a section is replaced without `track_changes: false`
- **THEN** the removed paragraphs are marked deleted and the new ones inserted, attributed to pi-outpost

#### Scenario: AnUnknownOrAmbiguousHeadingIsRefused
- **WHEN** the heading path matches no heading, or two headings
- **THEN** the call fails, lists the document's headings, and the document is unchanged

#### Scenario: InsertAndDeleteFollowTheOutline
- **WHEN** a section is inserted after "2. Scope" and "3. Risks" is deleted
- **THEN** the new section sits after all of section 2's subsections, and section 3 with its subsections is gone

#### Scenario: PendingRevisionsAreNotEditedOver
- **GIVEN** a section with an unaccepted tracked change
- **WHEN** an edit targets it
- **THEN** the call is refused and says why

#### Scenario: NewContentWearsTheDocumentsStyles
- **GIVEN** a document whose heading styles have localized ids
- **WHEN** a section with a subheading and a list is inserted
- **THEN** the subheading uses the document's second-level heading style, and the list its numbering

#### Scenario: TypedHeadingNumbersAreRemovedOnUpdate
- **GIVEN** a document that numbers its first two heading levels
- **WHEN** a section `# 3. Budget` with a subsection `## 3.1 Chiffres` is inserted
- **THEN** the headings read "Budget" and "Chiffres", and the result names the two headings changed

### Requirement: RestyleADocumentToATemplate

The system SHALL provide a `docx_restyle` tool that, given an existing `.docx` and a Word template
(`.dotx` or `.docx`), writes a copy of the document in the template's house style:

- the template's style definitions, theme and the numbering its styles use SHALL replace the
  document's; every style the document uses SHALL be matched to the template's style of the same
  name and its id rewritten; a style the template lacks SHALL be kept and named in the answer;
- fonts, sizes and colours set directly on runs and paragraph marks SHALL be removed, in the body
  (tables and text boxes included), headers and footers, footnotes and endnotes;
- every other formatting — bold, italic, underline, strike-through, superscript and subscript,
  highlight, spacing, indentation — SHALL be kept;
- the document's own lists, its text, tables, pictures, fields and comments SHALL be unchanged;
- the template's page size and margins SHALL replace every section's, keeping each section's
  orientation, only when `include` names `"page"`; the template's headers and footers SHALL
  replace the document's only when `include` names `"headers"`.

Before writing, the tool SHALL compare the text of every paragraph with the original and SHALL
write nothing if any differs. A document holding revisions not yet accepted SHALL be refused.

The removals SHALL be written as tracked formatting changes attributed to pi-outpost unless the
call passes `track_changes: false`; the answer SHALL say that the replaced style definitions are
not tracked. The result SHALL be written to the writable zone, and SHALL replace an existing file
only when asked to.

The body's final paragraph mark is the one exception: its removal SHALL be written directly even
when the other removals are tracked, and the answer SHALL say so. Word's *Accept all* works over
the main text story, which stops short of that mark, so a tracked change there survives both
*Accept all* and *Reject all* — the document goes on reporting a change its owner cannot clear
except by finding that one revision by hand. The removal still happens and is still counted.

#### Scenario: DocumentTakesTheTemplatesStyles
- **GIVEN** a document written by an English Word, whose heading 1 is Arial 16 pt under the id `Heading1`
- **WHEN** it is restyled with a template whose heading 1 is another font under the id `Titre1`
- **THEN** its headings reference `Titre1`, `styles.xml` holds the template's definition of heading 1, and `theme1.xml` is the template's

#### Scenario: HandSetFontsSizesAndColoursAreRemoved
- **GIVEN** runs in the body, a table cell, a header and a footnote that set a font, a size and a colour by hand
- **WHEN** the document is restyled
- **THEN** none of them sets a font, size or colour any more

#### Scenario: OtherFormattingIsKept
- **GIVEN** runs that are bold, italic, underlined, superscript and highlighted, and a paragraph with spacing set by hand, each also with a font set by hand
- **WHEN** the document is restyled
- **THEN** only the fonts are gone

#### Scenario: HeadingNumberingFollowsTheTemplateAndListsKeepTheirs
- **GIVEN** a template whose headings are numbered, and a document with a numbered list of its own
- **WHEN** the document is restyled
- **THEN** its headings are numbered by the template's definitions, and the list keeps its own

#### Scenario: PageSetupAndHeadersOnlyOnRequest
- **GIVEN** a template with other margins and its own header and footer, and a document with a landscape section
- **WHEN** the document is restyled without `include`, then with `include: ["page", "headers"]`
- **THEN** the first result keeps the document's margins, header and footer; the second has the template's margins in every section, the landscape section still landscape, and the template's header and footer

#### Scenario: AStyleTheTemplateLacksIsKept
- **GIVEN** a document with a custom paragraph style the template does not have
- **WHEN** it is restyled
- **THEN** its paragraphs keep that style, and the answer names it

#### Scenario: TheTextIsUnchanged
- **WHEN** any document is restyled
- **THEN** the text of every paragraph is the same as before, and the tool fails without writing if it would not be

#### Scenario: RemovalsAreTrackedByDefault
- **WHEN** a document is restyled without `track_changes: false`
- **THEN** every changed run carries a `w:rPrChange` by pi-outpost holding its old run properties, and the answer says the style definitions are not tracked

#### Scenario: AcceptAllLeavesNoChangeBehind
- **GIVEN** a document whose last paragraph mark sets a font, a size or a colour by hand
- **WHEN** it is restyled with tracking on, and every change is accepted in Word
- **THEN** the mark's removal was written directly rather than tracked, the answer says so, it is counted among the removals, and the document is left with no revision

#### Scenario: PendingRevisionsAreRefused
- **GIVEN** a document with an insertion nobody has accepted
- **WHEN** it is restyled
- **THEN** the call is refused, says why, and nothing is written

#### Scenario: TheOriginalIsKeptUnlessOverwriteIsAsked
- **WHEN** `docx_restyle` is called without `overwrite`
- **THEN** the original file is unchanged and the result is written to `output_path`

### Requirement: MermaidDiagramsAreDrawnInWordDocuments

`docx_create` and `docx_update` SHALL draw a ` ```mermaid ` fence as a picture in its place, an SVG
with a PNG behind it, with the Open WebUI document tools' renderer. A fence that cannot be drawn
SHALL be written as its source and named in the answer with the reason; an installation without the
renderer SHALL write every fence as its source and say so.

#### Scenario: AMermaidFenceBecomesAPicture
- **WHEN** `docx_create` is called with Markdown holding a valid flowchart in a ` ```mermaid ` fence, or `docx_update` appends one
- **THEN** the document holds, in that place, an SVG picture carrying the diagram's labels and a PNG behind it, the source is not written, and the answer has no note about it

#### Scenario: AnUndrawableMermaidIsNamed
- **WHEN** `docx_create` is called with a ` ```mermaid ` fence whose source does not parse
- **THEN** the document holds the source as code, and the answer notes that diagram 1 could not be drawn, with Mermaid's message

#### Scenario: WithoutARendererTheSourceStays
- **GIVEN** an installation that cannot draw Mermaid
- **WHEN** `docx_create` is called with a ` ```mermaid ` fence
- **THEN** the document holds the source as code and no picture, and the answer says this installation cannot draw Mermaid diagrams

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
