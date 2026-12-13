# Design

## D1. The client names what it was shown; the server resolves it

A `resume` query parameter carries the workspace id the server gave the client. Not `workspace`: it
is a path, which names no side session, and belongs to the embedding page. Bound from the first
message, the client never passes through the default project, unlike with a `switch_workspace` sent
after `hello`. Only a workspace already open is resumed, as with `switch_workspace`, and never under
`workspaceLock`. The client forgets it when its server or the embedding page's project changes. A
reload is a new client.

## D2. A grace once per absence

A dropped tab retries every 1.5 s: 15 s covers several attempts, and gives a user on another project,
which shows this one as waiting, time to come. One timer serves every question of an absence and
runs on past one whose command ends (found by Mistral Large 4's review: each short command restarted
it). Counting the absence as over at that end instead would cost a returning tab its grace. Once it
has run out, questions are refused at once until a client comes. Otherwise a server nobody watches would
wait it out host after host. A client arriving gives those waiting the usual five minutes.

## D3. Unanswered is not a new outcome

The grant tools refuse on a list of outcomes and run the command on any other: a new outcome would
run it. The quiet host is a `HostAnswer`, decided before the broker is asked. Why a question ended is
its signal's reason (`COMMAND_ENDED`), not an outcome.

## D4. A minute counts as unanswered

A command is stopped by default before its question expires: quieting expired questions alone would
quiet none. Counting any command's end would quiet a host after `curl -m 5`, which left no time to
answer. Only hosts are quieted, not explicit refusals (a rule does that) nor unseen questions, which
the next command must ask. The user's rules are read first, so allowing the host works meanwhile. A
new session ends it.

## D5. A notice holds nothing up

Notices live in memory, 20 at most per workspace, one per question. One nobody saw shows the project
as waiting once its turn is over, but does not keep it from being retired: it would hold a project on
an unwatched server forever. A retired project keeps its notices; a closed side session does not.
Dismissing the notice of a quiet host says someone is there, so the host is asked about again.

## D6. A push ends with its git, not with a command

The relay's registration of a git host is shared by the project's commands and asks through the
latest. Ended with that command, another's push would be refused: its own connection is what ends it.
