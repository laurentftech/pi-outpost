# Spec Delta

## ADDED Requirements

### Requirement: StreamedUploadRoute

The server SHALL expose `POST /files/upload?name=<name>&directory=<relative>[&workspace=<id>][&existing=1]`, taking the file's bytes as the body and storing them under the rules of the websocket `upload_file`. The project SHALL be named as for `/files/raw`. The body SHALL be written to disk as it arrives, never held whole. The answer SHALL be the written path, and open trees SHALL be told.

#### Scenario: UploadStreamedOverHttp
- **WHEN** a client posts a binary file for the uploads directory of an open project
- **THEN** the bytes are stored unchanged, the answer is the written path, and open trees are told

#### Scenario: UploadPastTheSocketLimit
- **WHEN** a client posts a 40 MB file, over the websocket's 25 MB
- **THEN** it is stored whole

### Requirement: StreamedUploadCeiling

A body SHALL be refused above `uploads.maxBytes` (default 512 MiB): before writing when its declared length is over, and as soon as the bytes written pass it otherwise, leaving no file behind. The session snapshot SHALL announce the ceiling as `uploadMaxBytes`.

#### Scenario: UploadOverTheCeilingRefused
- **GIVEN** `uploads.maxBytes` of 1 KiB
- **WHEN** a client posts more, declaring its length or streaming without one
- **THEN** the upload is refused, and neither the file nor its temporary copy is left on disk

### Requirement: StreamedUploadIsGuarded

The route SHALL require the Bearer token in its header, refuse a foreign Host or Origin with 403, and refuse any content type but `application/octet-stream` with 415. A project that is not open SHALL be answered 404. A page on an allowed origin SHALL be able to post and read the answer.

#### Scenario: UploadRefusals
- **WHEN** a client posts with a wrong token, from a foreign origin, as another content type, for a project that is not open, outside the writable zone, or under a name that is a path
- **THEN** each is refused with 401, 403, 415, 404, 403 and 400, and nothing is written

#### Scenario: EmbeddedPageMayUpload
- **GIVEN** a page on an allowed origin
- **WHEN** it asks the preflight, then posts a file
- **THEN** the preflight allows the POST, and the answer is readable by that origin
