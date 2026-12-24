## MODIFIED Requirements

### Requirement: ExportsWorkInTheEmbed

The embed SHALL export the poster to PDF, Word and PowerPoint and download the file in the browser, without reaching the tool server.

#### Scenario: AWordFileFromTheEmbed
- **WHEN** the person exports to Word in the embed
- **THEN** the browser downloads the `.docx`, and no request goes to the tool server

#### Scenario: APdfFromTheEmbed
- **WHEN** the person exports to PDF in the embed, whether it may be edited or not
- **THEN** the browser downloads the `.pdf`, and no request goes to the tool server
