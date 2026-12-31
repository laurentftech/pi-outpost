/**
 * What a failed provider request says in the bubble the user reads.
 *
 * The reported case is verbatim: a proxy in front of the model answered with a
 * whole HTML page, and it reached the transcript with its markup intact.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeProviderError } from "@pi-outpost/shared/provider-error";

describe("describeProviderError", () => {
  it("turns the reported gateway timeout into one line", () => {
    const reported = "504 <html><body><h1>504 Gateway Time-out</h1> The server didn't respond in time. </body></html>";
    assert.equal(describeProviderError(reported), "504 Gateway Time-out The server didn't respond in time.");
  });

  it("leaves a message somebody wrote to be read exactly as it is", () => {
    // The normal case, and the one worth protecting: a provider that explains
    // itself must not be reworded, reflowed, or truncated into a summary.
    for (const message of [
      "The provider refused the request: context length exceeded",
      "rate limit reached for gpt-4o; retry in 20s",
      "Connection lost",
      "Error: read ECONNRESET",
    ]) {
      assert.equal(describeProviderError(message), message);
    }
  });

  it("never cuts prose, however long — the long one is the one worth reading", () => {
    // The failure this guard exists for. A tool-call parser refusing the model's
    // output quotes that output back, and the quote is the diagnosis: which byte
    // it choked on, and what surrounded it. The old 300-character bound landed
    // mid-quote and threw exactly that away, leaving a position with nothing to
    // look at. Bounding is for a page's furniture, never for a sentence.
    const quoted = [
      'Failed to parse input at pos 2040: <tool_call>',
      '<function=write>',
      '<parameter=content>',
      '# Specification: ci-taskfile'.padEnd(2400, ' .'),
      '</parameter>',
    ].join('\n');
    assert.ok(quoted.length > 2000, `the case is a long one, got ${quoted.length}`);
    assert.equal(describeProviderError(quoted), quoted);

    // Nothing in a Qwen tool call reads as a page: <parameter> is not <p>, so
    // this must not fall into the markup branch and be flattened either.
    assert.ok(describeProviderError(quoted).includes('<function=write>'), 'tags survive');
    assert.ok(describeProviderError(quoted).includes('\n'), 'line structure survives');
  });

  it("keeps a status the caller prefixed, without repeating it", () => {
    assert.equal(
      describeProviderError("502 <html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>"),
      "502 Bad Gateway nginx",
    );
    // No prefix to keep: the page carries the code itself.
    assert.equal(describeProviderError("<html><body><h1>503 Service Unavailable</h1></body></html>"), "503 Service Unavailable");
  });

  it("drops markup that is not prose, and decodes what the page escaped", () => {
    const page = [
      "<!doctype html><html><head><style>body{color:red}</style>",
      "<script>location.reload()</script></head>",
      "<body><p>Upstream said &quot;too many requests&quot; &amp; closed the connection</p></body></html>",
    ].join("");
    assert.equal(describeProviderError(page), 'Upstream said "too many requests" & closed the connection');
  });

  it("bounds a page that is mostly furniture", () => {
    const long = `<html><body><p>${"the upstream server is unavailable. ".repeat(40)}</p></body></html>`;
    const described = describeProviderError(long);
    assert.ok(described.length <= 300, `bounded, got ${described.length}`);
    assert.ok(described.endsWith("…"), "says it was cut");
    assert.ok(described.startsWith("the upstream server is unavailable."));
  });

  it("returns the input untouched when there is nothing to recover", () => {
    // A page with no text at all: better the raw body than an empty bubble that
    // says an error happened and nothing else.
    const empty = "<html><body></body></html>";
    assert.equal(describeProviderError(empty), empty);
    assert.equal(describeProviderError(""), "");
    assert.equal(describeProviderError("   "), "");
  });

  // Verbatim from the providers, cut only where a body repeats itself.
  it("says what an API's JSON refusal says, behind its status", () => {
    assert.equal(
      describeProviderError(
        `Mistral API error (402): {"object":"error","message":"Your plan's monthly included Vibe usage is used up · resets 2027-01-01 00:00 UTC. Enable pay-as-you-go to keep going.","type":"billing_vibe_budget_exhausted","param":null,"code":"2304","raw_status_code":402}`,
      ),
      "Mistral API error (402): Your plan's monthly included Vibe usage is used up · resets 2027-01-01 00:00 UTC. Enable pay-as-you-go to keep going.",
    );
    assert.equal(
      describeProviderError('OAuth refresh failed for openai: OpenAI OAuth token request failed (400): {\n  "error": "invalid_grant"\n}'),
      "OAuth refresh failed for openai: OpenAI OAuth token request failed (400): invalid_grant",
    );
    assert.equal(
      describeProviderError('529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"},"request_id":"req_1"}'),
      "529: Overloaded",
    );
    assert.equal(
      describeProviderError('422: {"detail":[{"loc":["body","model"],"msg":"field required"},{"loc":["body","n"],"msg":"not an integer"}]}'),
      "422: field required; not an integer",
    );
  });

  it("gives the time a rate limit is lifted, which only a quoted header holds", () => {
    const message =
      "Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day: https://openrouter.ai/settings/credits?utm_source=api&utm_campaign=free_daily_limit";
    const body = (reset: string) =>
      `429: ${JSON.stringify({
        message,
        code: 429,
        metadata: { headers: { "X-RateLimit-Limit": "50", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": reset }, provider_name: null, previous_errors: [{ code: 429, message }] },
      })}`;
    assert.equal(describeProviderError(body("1798761600000")), `429: ${message} — Resets 2027-01-01 00:00 UTC.`);
    assert.equal(describeProviderError(body("1798761600")), `429: ${message} — Resets 2027-01-01 00:00 UTC.`);
    // A delay, or nonsense: no date is better than a wrong one.
    for (const reset of ["60", "soon", "9e99", ""]) assert.equal(describeProviderError(body(reset)), `429: ${message}`);
  });

  it("reads a body quoted inside another, and what the provider behind a gateway said", () => {
    const google = JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }, null, 2);
    assert.equal(describeProviderError(JSON.stringify({ error: { message: `${google}\n`, code: 400, status: "" } })), "400: API key not valid. Please pass a valid API key.");
    assert.equal(
      describeProviderError(`502: ${JSON.stringify({ error: { message: "Provider returned error", code: 502, metadata: { raw: '{"error":{"message":"model is loading"}}' } } })}`),
      "502: Provider returned error: model is loading",
    );
    assert.equal(
      describeProviderError(`504: ${JSON.stringify({ message: "<html><body><h1>504 Gateway Time-out</h1></body></html>" })}`),
      "504 Gateway Time-out",
    );
  });

  it("leaves alone JSON that is not a refusal's wrapping", () => {
    for (const message of [
      // The quote is the diagnosis.
      'Failed to parse the tool call: {"message":"hello","path":"a.md"}',
      // Cut short, no sentence in it, or followed by more.
      '500: {"error":{"message":"cut',
      '500: {"trace":"abc","code":7}',
      '500: {"message":"no"} while calling {"tool":1}',
      "500: {}",
      '500: ["message"]',
    ]) {
      assert.equal(describeProviderError(message), message);
    }
  });

  it("survives a body nested without end", () => {
    let nested: unknown = "deep";
    for (let i = 0; i < 40; i++) nested = { error: nested };
    const message = `500: ${JSON.stringify(nested)}`;
    assert.equal(describeProviderError(message), message);
  });
});
