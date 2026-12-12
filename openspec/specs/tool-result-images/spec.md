# tool-result-images Specification

## Purpose
Show in the conversation the pictures a tool's result holds, within bounds, live and after a reload, and say when some are not shown.

## Requirements

### Requirement: ToolResultPicturesAreShown

A tool card SHALL show the pictures its result holds, in order, whether the card is folded or
open, live and after a reload alike. Only PNG, JPEG, GIF and WebP pictures SHALL be sent to the
browser, at most 8 per result, each at most 2 MB and together at most 4 MB as sent; the card
SHALL state how many pictures of the result it does not show.

#### Scenario: AToolsPictureIsShown
- **GIVEN** a tool whose result holds text and a PNG
- **WHEN** the tool ends
- **THEN** the browser receives the PNG with the tool's end, and its card shows it while folded

#### Scenario: APictureNotShownIsCounted
- **GIVEN** a tool whose result holds an SVG, or a picture past the bounds
- **WHEN** the tool ends
- **THEN** that picture is not sent, and the card says one more image was not shown

#### Scenario: APictureSurvivesAReload
- **GIVEN** a tool call whose result held a PNG
- **WHEN** a client connects afterwards
- **THEN** the tool item of its snapshot carries the PNG
