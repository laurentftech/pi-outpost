/**
 * The approval of grants: who answers, when no answer is a refusal, and what each request leaves
 * in the server's log.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ServerMessage } from "@pi-outpost/shared";
import { COMMAND_ENDED } from "../src/commandEnded.ts";
import { grantLogLine, SandboxGrantBroker, type GrantBrokerOptions } from "../src/sandboxGrantBroker.ts";

const grant = { hosts: ["example.com"], directories: [{ path: "/work/beside", access: "write" as const }] };

const connection = { kind: "connection" as const, command: "uv sync", grant: { hosts: ["pypi.org"], directories: [] }, reason: "connecting", overridesReadOnly: false };
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function broker(options: { clients?: boolean } & Pick<GrantBrokerOptions, "timeoutMs" | "graceMs" | "quietMs" | "unansweredMs" | "makeRule"> = {}) {
  const announced: ServerMessage[] = [];
  const logged: string[] = [];
  let pendingChanges = 0;
  const instance = new SandboxGrantBroker({
    announce: (message) => announced.push(message),
    hasClients: () => options.clients ?? true,
    log: (line) => logged.push(line),
    onPendingChanged: () => pendingChanges++,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
    ...(options.quietMs === undefined ? {} : { quietMs: options.quietMs }),
    ...(options.unansweredMs === undefined ? {} : { unansweredMs: options.unansweredMs }),
    ...(options.makeRule === undefined ? {} : { makeRule: options.makeRule }),
  });
  const requested = () => announced.filter((m): m is Extract<ServerMessage, { type: "sandbox_grant_request" }> => m.type === "sandbox_grant_request").map((m) => m.request);
  const resolved = () => announced.filter((m) => m.type === "sandbox_grant_resolved");
  return { instance, announced, logged, requested, resolved, pendingChanges: () => pendingChanges };
}

const ask = { kind: "command" as const, command: "curl https://example.com/", grant, reason: "check the page", overridesReadOnly: false };

describe("SandboxGrantBroker", () => {
  test("a request is shown with its exact command, grant and reason, and answered once", async () => {
    const b = broker();
    const outcome = b.instance.ask(ask);
    const [request] = b.requested();
    assert.equal(request.command, ask.command);
    assert.deepEqual(request.grant, grant);
    assert.equal(request.reason, "check the page");
    assert.ok(request.expiresAt > Date.now());
    assert.deepEqual(b.instance.state().pending.map((p) => p.id), [request.id], "pending in the snapshot, for a client that reloads");
    assert.equal(b.instance.answer(request.id, "once"), true);
    assert.equal(await outcome, "approved-once");
    assert.deepEqual(b.instance.sessionGrants(), { hosts: [], directories: [] }, "once is not for the session");
    assert.equal(b.instance.state().pending.length, 0);
  });

  // openlore: scenario=TheInterfaceInUseDecides spec=agent-browser
  test("a page is accepted for the session at most, grants the sandbox nothing, and says which client accepted", async () => {
    const b = broker({ makeRule: () => assert.fail("a page makes no rule") });
    const agents: Array<string | undefined> = [];
    const page = { ...ask, kind: "browser" as const, command: "game.html", grant: { hosts: [], directories: [] }, answeredFrom: (userAgent: string | undefined) => agents.push(userAgent) };
    const outcome = b.instance.ask(page);
    const { id } = b.requested()[0];
    assert.equal(b.instance.answer(id, "always-allow"), false);
    assert.equal(b.instance.state().pending.length, 1, "an answer that cannot be is none");
    assert.equal(b.instance.answer(id, "session", { userAgent: "Edge" }), true);
    assert.equal(await outcome, "approved-session");
    assert.deepEqual(agents, ["Edge"]);
    assert.deepEqual(b.instance.sessionGrants(), { hosts: [], directories: [] });
  });

  // openlore: scenario=ARefusedRequestRunsNothing spec=sandbox-approved-grants
  test("ARefusedRequestRunsNothing: a refusal resolves as refused, and grants nothing", async () => {
    const b = broker();
    const outcome = b.instance.ask(ask);
    b.instance.answer(b.requested()[0].id, "refuse");
    assert.equal(await outcome, "refused");
    assert.deepEqual(b.instance.sessionGrants(), { hosts: [], directories: [] });
  });

  test("a refusal from a client answering for nobody (pi-outpost -p) is no one's: unattended, not the user's", async () => {
    const b = broker();
    const outcome = b.instance.ask(ask);
    b.instance.answer(b.requested()[0].id, "refuse", { unattended: true });
    assert.equal(await outcome, "unattended");
    // Only a refusal: an unattended approval is still the approval --grants asked for.
    const allowed = b.instance.ask(ask);
    b.instance.answer(b.requested()[1].id, "once", { unattended: true });
    assert.equal(await allowed, "approved-once");
  });

  // openlore: scenario=TheFirstAnswerWins spec=sandbox-approved-grants
  test("TheFirstAnswerWins: the first answer decides, a later one is ignored, every client is told", async () => {
    const b = broker();
    const outcome = b.instance.ask(ask);
    const { id } = b.requested()[0];
    assert.equal(b.instance.answer(id, "once"), true);
    assert.equal(b.instance.answer(id, "refuse"), false, "the second answer changes nothing");
    assert.equal(await outcome, "approved-once");
    assert.deepEqual(b.resolved(), [{ type: "sandbox_grant_resolved", id, outcome: "approved-once" }], "one resolution, to every client");
    assert.equal(b.instance.answer("not-a-request", "once"), false);
  });

  // openlore: scenario=NoAnswerIsARefusal spec=sandbox-approved-grants
  test("NoAnswerIsARefusal: unanswered in time it expires, aborted it is aborted; the dialog closes either way", async () => {
    const late = broker({ timeoutMs: 30 });
    assert.equal(await late.instance.ask(ask), "expired");
    assert.equal(late.resolved().length, 1);
    assert.equal(late.instance.state().pending.length, 0);

    const aborted = broker();
    const controller = new AbortController();
    const outcome = aborted.instance.ask({ ...ask, signal: controller.signal });
    controller.abort();
    assert.equal(await outcome, "aborted");
    assert.deepEqual(aborted.resolved().map((m) => m.type === "sandbox_grant_resolved" && m.outcome), ["aborted"]);
    // Already aborted: never shown at all.
    const before = broker();
    assert.equal(await before.instance.ask({ ...ask, signal: AbortSignal.abort() }), "aborted");
    assert.equal(before.requested().length, 0);
  });

  // openlore: scenario=NobodyToAskIsARefusal spec=sandbox-approved-grants
  test("NobodyToAskIsARefusal: with no client by the end of the grace, every waiting request is refused; the next ones at once", async () => {
    const b = broker({ clients: false, graceMs: 200 });
    const started = Date.now();
    const both = [b.instance.ask(ask), b.instance.ask(connection)];
    assert.equal(b.instance.hasPending, true, "the project waits for the user meanwhile");
    assert.deepEqual(await Promise.all(both), ["unattended", "unattended"]);
    assert.ok(Date.now() - started >= 190, "not before the grace");
    assert.equal(b.requested().length, 0, "never shown");
    assert.match(b.logged[0], /refused, no one to ask/);
    // One grace per absence: a server nobody watches does not wait it out host after host.
    const again = Date.now();
    assert.equal(await b.instance.ask({ ...connection, grant: { hosts: ["other.example"], directories: [] } }), "unattended");
    assert.ok(Date.now() - again < 100, "refused at once");
    assert.equal(b.instance.hasPending, false);
  });

  // openlore: scenario=AClientBackInTimeIsAsked spec=sandbox-approved-grants
  test("AClientBackInTimeIsAsked: a client arriving within the grace finds the request, and has the usual time to answer", async () => {
    const options = { clients: false, graceMs: 60 };
    const b = broker(options);
    const outcome = b.instance.ask(connection);
    options.clients = true;
    b.instance.clientArrived();
    const [request] = b.instance.state().pending;
    assert.ok(request.expiresAt > Date.now() + 60_000, "the usual time");
    await tick(150);
    assert.equal(b.instance.state().pending.length, 1, "the grace no longer runs");
    b.instance.answer(request.id, "once");
    assert.equal(await outcome, "approved-once");
    assert.deepEqual(b.instance.state().notices, []);
  });

  test("a client arriving after a refusal gives the next absence a grace of its own", async () => {
    const b = broker({ clients: false, graceMs: 40 });
    assert.equal(await b.instance.ask(connection), "unattended");
    b.instance.clientArrived();
    const outcome = b.instance.ask(connection);
    assert.equal(b.instance.hasPending, true, "waiting again, not refused at once");
    assert.equal(await outcome, "unattended");
  });

  // openlore: scenario=AQuestionNobodySawIsTold spec=sandbox-approved-grants
  test("AQuestionNobodySawIsTold: one notice however often it is asked, in the snapshot, until dismissed; a new session keeps it", async () => {
    const b = broker({ clients: false, graceMs: 20 });
    await b.instance.ask(connection);
    await b.instance.ask({ ...connection, command: "uv sync again" });
    const notices = b.instance.state().notices!;
    assert.deepEqual(notices.map(({ cause, kind, command, grant: asked }) => ({ cause, kind, command, hosts: asked.hosts })), [{ cause: "unattended", kind: "connection", command: "uv sync again", hosts: ["pypi.org"] }]);
    assert.deepEqual(b.announced.at(-1), { type: "sandbox_grant_notices", notices });
    assert.equal(b.instance.hasUnseenNotice, true);
    assert.equal(b.instance.isQuiet("pypi.org"), false, "never asked: the next question is asked");
    b.instance.endSession();
    assert.equal(b.instance.state().notices?.length, 1);
    b.instance.dismissNotice("not-a-notice");
    assert.equal(b.instance.state().notices?.length, 1);
    b.instance.dismissNotice(notices[0].id);
    assert.deepEqual(b.announced.at(-1), { type: "sandbox_grant_notices", notices: [] });
    assert.equal(b.instance.hasUnseenNotice, false);
  });

  test("notices are bounded: the oldest goes first", async () => {
    const b = broker({ clients: false, graceMs: 10 });
    for (let i = 0; i < 25; i++) await b.instance.ask({ ...connection, grant: { hosts: [`h${i}.example`], directories: [] } });
    const hosts = b.instance.state().notices!.map((notice) => notice.grant.hosts[0]);
    assert.equal(hosts.length, 20);
    assert.deepEqual([hosts[0], hosts.at(-1)], ["h5.example", "h24.example"]);
  });

  // openlore: scenario=AnUnansweredHostIsQuietForAWhile spec=sandbox-approved-grants
  test("AnUnansweredHostIsQuietForAWhile: an expired host is quiet until its time, whatever its case; nothing else is", async () => {
    const b = broker({ timeoutMs: 20, quietMs: 150 });
    assert.equal(await b.instance.ask(connection), "expired");
    assert.equal(b.instance.isQuiet("PyPI.org"), true);
    assert.equal(b.instance.isQuiet("files.pythonhosted.org"), false, "another host");
    const [notice] = b.instance.state().notices!;
    assert.equal(notice.cause, "unanswered");
    assert.ok(notice.quietUntil! > Date.now());
    await tick(200);
    assert.equal(b.instance.isQuiet("pypi.org"), false, "its time passed");
    // A command's own request quiets nothing: the agent was told, and asks for something else.
    const other = broker({ timeoutMs: 20 });
    assert.equal(await other.instance.ask(ask), "expired");
    assert.equal(other.instance.isQuiet("example.com"), false);
    assert.deepEqual(other.instance.state().notices, []);
  });

  test("a refusal by the user, or a turn stopped, quiets nothing and leaves no notice", async () => {
    const b = broker({ unansweredMs: 0 });
    const refused = b.instance.ask(connection);
    b.instance.answer(b.requested()[0].id, "refuse");
    await refused;
    const controller = new AbortController();
    const stopped = b.instance.ask({ ...connection, signal: controller.signal });
    controller.abort();
    assert.equal(await stopped, "aborted");
    assert.equal(b.instance.isQuiet("pypi.org"), false);
    assert.deepEqual(b.instance.state().notices, []);
  });

  // openlore: scenario=DismissingAsksAgain spec=sandbox-approved-grants
  test("DismissingAsksAgain: dismissing an unanswered notice ends its quiet; so does a new session, with its notice", async () => {
    const b = broker({ timeoutMs: 20 });
    await b.instance.ask(connection);
    b.instance.dismissNotice(b.instance.state().notices![0].id);
    assert.equal(b.instance.isQuiet("pypi.org"), false);
    await b.instance.ask(connection);
    assert.equal(b.instance.isQuiet("pypi.org"), true);
    b.instance.endSession();
    assert.equal(b.instance.isQuiet("pypi.org"), false);
    assert.deepEqual(b.instance.state().notices, []);
  });

  // openlore: scenario=ALongWaitCountsAsUnanswered spec=sandbox-approved-grants
  test("ALongWaitCountsAsUnanswered: a host still waiting when its command ends is quiet past a minute, and only then", async () => {
    const long = broker({ unansweredMs: 30 });
    const command = new AbortController();
    const outcome = long.instance.ask({ ...connection, signal: command.signal });
    await tick(60);
    command.abort(COMMAND_ENDED);
    assert.equal(await outcome, "aborted");
    assert.equal(long.resolved().length, 1, "its dialog closes");
    assert.equal(long.instance.isQuiet("pypi.org"), true);

    const short = broker();
    const brief = new AbortController();
    const cut = short.instance.ask({ ...connection, signal: brief.signal });
    brief.abort(COMMAND_ENDED);
    assert.equal(await cut, "aborted");
    assert.equal(short.instance.isQuiet("pypi.org"), false, "the user had no time to answer");
    assert.deepEqual(short.instance.state().notices, []);
  });

  test("commands ending within the grace do not start it again: the absence has one, however many they are", async () => {
    const b = broker({ clients: false, graceMs: 200 });
    const started = Date.now();
    const outcomes: string[] = [];
    while (Date.now() - started < 400) {
      const command = new AbortController();
      const outcome = b.instance.ask({ ...connection, signal: command.signal });
      await tick(50);
      command.abort(COMMAND_ENDED);
      outcomes.push(await outcome);
    }
    assert.equal(outcomes[0], "aborted", "the first ended within the grace");
    assert.equal(outcomes.at(-1), "unattended", "the grace ran out meanwhile");
    const again = Date.now();
    assert.equal(await b.instance.ask(connection), "unattended");
    assert.ok(Date.now() - again < 100, "refused at once");
  });

  test("a command ending within the grace still leaves word of the question nobody saw", async () => {
    const b = broker({ clients: false });
    const command = new AbortController();
    const outcome = b.instance.ask({ ...connection, signal: command.signal });
    command.abort(COMMAND_ENDED);
    assert.equal(await outcome, "aborted");
    assert.deepEqual(b.instance.state().notices!.map((notice) => notice.cause), ["unattended"]);
  });

  test("a session grant is kept, merged, announced; ending the session aborts what waits and ends the grants", async () => {
    const b = broker();
    const first = b.instance.ask(ask);
    b.instance.answer(b.requested()[0].id, "session");
    assert.equal(await first, "approved-session");
    assert.deepEqual(b.instance.sessionGrants(), grant);
    assert.ok(b.announced.some((m) => m.type === "sandbox_grants" && m.active.hosts.length === 1 && m.active.hosts[0] === "example.com"));

    const waiting = b.instance.ask({ ...ask, command: "ls" });
    b.instance.endSession();
    assert.equal(await waiting, "aborted");
    assert.deepEqual(b.instance.sessionGrants(), { hosts: [], directories: [] });
    assert.deepEqual(b.announced.at(-1), { type: "sandbox_grants", active: { hosts: [], directories: [] } });
  });

  // openlore: scenario=AGrantLeavesATrace spec=sandbox-approved-grants
  test("AGrantLeavesATrace: one log line per request naming the outcome, each target, the command and the reason", async () => {
    const b = broker({ timeoutMs: 20 });
    const once = b.instance.ask(ask);
    b.instance.answer(b.requested()[0].id, "once");
    await once;
    const session = b.instance.ask(ask);
    b.instance.answer(b.requested()[1].id, "session");
    await session;
    const refused = b.instance.ask(ask);
    b.instance.answer(b.requested()[2].id, "refuse");
    await refused;
    await b.instance.ask(ask);
    assert.deepEqual(b.logged, [
      '[sandbox] grant approved once: host example.com, read-write /work/beside for "curl https://example.com/" — check the page',
      '[sandbox] grant approved for the session: host example.com, read-write /work/beside for "curl https://example.com/" — check the page',
      '[sandbox] grant refused: host example.com, read-write /work/beside for "curl https://example.com/" — check the page',
      '[sandbox] grant expired: host example.com, read-write /work/beside for "curl https://example.com/" — check the page',
    ]);
    assert.equal(grantLogLine("forbidden", "read /srv/agent", "cat x", "need\nit"), '[sandbox] grant forbidden: read /srv/agent for "cat x" — need it', "one line, whatever the reason holds");
  });
});
