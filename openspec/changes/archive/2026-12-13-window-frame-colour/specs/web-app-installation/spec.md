## ADDED Requirements

### Requirement: TheFrameMatchesThePage

The theme colour the standalone page declares SHALL be the page's own background colour, in the light
and the dark theme, including when the theme chosen in the app is not the system's.

#### Scenario: TheFrameFollowsTheChosenTheme
- **WHEN** the interface opens in either system theme, then the other theme is chosen in the app
- **THEN** every theme colour the page declares is the background the page shows, before and after
