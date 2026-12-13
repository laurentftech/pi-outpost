# Spec Delta

## ADDED Requirements

### Requirement: SessionListReadsWhatChanged

Listing a project's saved sessions SHALL give the same sessions, with the same details and in the same order, as the SDK's `SessionManager.list`, and SHALL read again only the session files whose size or modification time changed since they were last read. A session file created or deleted since the last listing SHALL be listed, or no longer listed, at once.

#### Scenario: TheListIsTheSdksList
- **GIVEN** session files of every shape the SDK decides something about — named, renamed to nothing, malformed lines, no session header, another project's, content that is not text, sessions of equal date
- **WHEN** the sessions are listed, in a shared session directory and in the project's own
- **THEN** the list equals `SessionManager.list` on the same files, and again when listed a second time from what was kept

#### Scenario: OnlyChangedFilesAreRead
- **GIVEN** a listed session file rewritten with the same size and modification time
- **WHEN** the sessions are listed again
- **THEN** the session is listed as it was first read; once the file is appended to, it is read again and the list equals the SDK's

#### Scenario: CreatedAndDeletedSessionsAreSeenAtOnce
- **GIVEN** a listing already made
- **WHEN** a session file is created and another deleted
- **THEN** the next listing has the new one, not the deleted one, and equals the SDK's
