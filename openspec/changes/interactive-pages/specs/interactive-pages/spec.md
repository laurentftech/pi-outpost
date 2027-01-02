# Spec Delta

## ADDED Requirements

### Requirement: TheAgentCanDrawAnInteractivePage

The agent SHALL have a tool, `present_page`, that draws an HTML page it wrote in the conversation, in the card of its call.
The tool SHALL be available without a setting and without `tool_search`. It SHALL write no file in the project.

#### Scenario: TheAgentDrawsAPage
- **GIVEN** a page with a slider and a curve drawn with D3
- **WHEN** the agent calls `present_page` with it
- **THEN** the curve is drawn in the conversation
- **AND** moving the slider changes it

#### Scenario: ThePageToolNeedsNoSearch
- **WHEN** a session starts
- **THEN** `present_page` is among the tools declared to the model, not behind `tool_search`

#### Scenario: AReopenedConversationDrawsThePageAgain
- **GIVEN** a conversation that holds a page
- **WHEN** the browser reloads it
- **THEN** the page is drawn again, and works

#### Scenario: ThePageWorksInTheWidget
- **GIVEN** pi-outpost embedded in a site of another origin
- **WHEN** the agent draws a page that uses D3
- **THEN** the page works, and can be downloaded

### Requirement: APageThatCannotWorkIsNotShown

The tool SHALL refuse an empty page, a page over its size limit, a page that loads a script, style, font, picture or frame
from the network, and a classic script that does not parse. The refusal SHALL say why. The server SHALL never run the page.

#### Scenario: APageThatCannotWorkIsRefused
- **GIVEN** a page that loads D3 from a public address
- **WHEN** the agent calls `present_page` with it
- **THEN** no page is drawn
- **AND** the agent reads that D3 is already there

### Requirement: ThePageIsIsolated

A page SHALL have no access to the application, its storage or its page. It SHALL send no request, open no window and take
its frame to no other address.

#### Scenario: ThePageReachesNothing
- **GIVEN** a page that tries a request, a picture, a beacon, a popup, a navigation and its parents' content
- **WHEN** it is drawn
- **THEN** the server it aims at receives nothing
- **AND** no window is opened

#### Scenario: ALinkDoesNotReplaceThePage
- **GIVEN** a page with a link to another address, a link to one of its parts and a form
- **WHEN** the reader uses each
- **THEN** nothing is sent and the page stays in place
- **AND** the reader is told that the link to another address was not opened

### Requirement: ThePageSitsInTheConversation

A page SHALL be as high as its content, within bounds, and SHALL follow the application's theme without being drawn again.

#### Scenario: ThePageIsAsHighAsItsContent
- **GIVEN** a page whose content is as high as its window
- **WHEN** it is drawn
- **THEN** its height settles

#### Scenario: ThePageFollowsTheTheme
- **GIVEN** a page whose slider the reader moved
- **WHEN** the reader changes the theme
- **THEN** the page's colours change
- **AND** the slider stays where it was

### Requirement: ThePageDrawsItsFormulas

LaTeX between `$…$` or `$$…$$` in the text of a page SHALL be drawn as a formula, without the page loading anything for it,
and in the downloaded file too. An amount of money, a script, and LaTeX that cannot be read SHALL be left as written.

#### Scenario: AFormulaInTheTextIsDrawn
- **GIVEN** a page whose text holds `$m \ddot{x} + k x = 0$`, and whose script uses `${…}`
- **WHEN** it is drawn, then downloaded
- **THEN** the formula is drawn in both, and no `$` of it is left
- **AND** the script works as written

#### Scenario: AnAmountIsNotAFormula
- **GIVEN** a page whose text says "from $5 to $10"
- **WHEN** it is drawn
- **THEN** the text reads "from $5 to $10"

### Requirement: TheReaderKeepsControlOfThePage

The reader SHALL be able to enlarge the page, download it as one file that works alone, and read its source. An error of the
page's script SHALL be shown under it, with a way to ask the agent for a correction.

#### Scenario: TheReaderEnlargesAndKeepsThePage
- **GIVEN** a page that uses D3
- **WHEN** the reader enlarges it, closes it, then downloads it
- **THEN** it is drawn larger, and Escape pressed in the page closes that view
- **AND** the downloaded file draws the page without pi-outpost

#### Scenario: TheSourceStaysReachable
- **WHEN** the reader asks for the source
- **THEN** the page's HTML is shown as text

#### Scenario: AnErrorOfThePageIsShown
- **GIVEN** a page whose script fails
- **WHEN** it is drawn
- **THEN** the error is shown under it
- **AND** asking for a correction puts the request in the composer, without sending it

#### Scenario: TheExportNamesThePage
- **WHEN** a conversation that holds a page is exported as HTML
- **THEN** the file names the page and holds its source as text
- **AND** holds no script of the page
