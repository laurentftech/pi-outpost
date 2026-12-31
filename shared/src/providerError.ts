/**
 * What a failed request from a model provider should say in a chat bubble.
 *
 * Providers do not fail in JSON. A proxy in front of one answers with a whole
 * HTML page, and the SDK hands that body on verbatim, so a gateway timeout
 * reached the transcript as:
 *
 *   504 <html><body><h1>504 Gateway Time-out</h1> The server didn't respond in
 *   time. </body></html>
 *
 * Every word a reader needs is in there, wrapped in markup that is not for them.
 * This turns such a body into one line, and leaves anything that was already a
 * sentence alone — a provider that writes a plain message is the normal case and
 * must not be reworded or cut. Only text recovered from a page is bounded.
 *
 * An API's own refusal comes the same way, as the JSON body behind its status:
 *
 *   Mistral API error (402): {"object":"error","message":"Your plan's monthly…
 *
 * There the sentence is a field, and it is that field which is shown.
 *
 * For a page, deliberately not a parser: the input is whatever an unknown intermediary chose
 * to send, so this reads as "recover the words", never "understand the document".
 */

/**
 * Bounds what is recovered from a page, and nothing else.
 *
 * A page is furniture around a sentence, and the sentence is near the top, so
 * cutting the rest costs nothing. Prose is not bounded at all: see below.
 */
const MAX_RECOVERED_LENGTH = 300;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
  nbsp: " ",
};

const decodeEntities = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    const known = ENTITIES[name.toLowerCase()];
    if (known !== undefined) return known;
    const numeric = /^#x/i.test(name)
      ? Number.parseInt(name.slice(2), 16)
      : /^#/.test(name)
        ? Number.parseInt(name.slice(1), 10)
        : Number.NaN;
    return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : whole;
  });

/** Whether this body is markup rather than a message somebody wrote to be read. */
const looksLikeMarkup = (text: string): boolean => /<\s*(!doctype|html|body|head|h[1-6]|p|div|title|center|pre)\b/i.test(text);

function textFromMarkup(markup: string): string {
  const withoutInvisible = markup
    // Script and style carry text that is not prose, and reads as noise.
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  return decodeEntities(withoutInvisible.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

function parseObject(text: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The sentence an API's error body carries, wherever that API puts it: `message`, `error` (a
 * string or an object), `error_description` (OAuth), `detail` (FastAPI, a list at times). A
 * gateway quotes the body it received as a string: that one is read in its turn.
 */
function sentenceOf(value: unknown, depth = 0): string | undefined {
  if (depth > 6) return undefined;
  if (typeof value === "string") {
    const text = value.trim();
    const quoted = text.startsWith("{") ? parseObject(text) : undefined;
    return (quoted && sentenceOf(quoted, depth + 1)) ?? (text === "" ? undefined : text);
  }
  if (Array.isArray(value)) {
    const sentences = value.map((entry) => sentenceOf(entry, depth + 1)).filter((entry) => entry !== undefined);
    return sentences.length > 0 ? [...new Set(sentences)].join("; ") : undefined;
  }
  if (!isObject(value)) return undefined;
  for (const field of ["error_description", "message", "msg", "error", "errors", "detail"]) {
    const sentence = sentenceOf(value[field], depth + 1);
    if (sentence === undefined) continue;
    // OpenRouter says "Provider returned error" and keeps what the provider said beside it.
    const upstream = isObject(value.metadata) ? sentenceOf(value.metadata.raw, depth + 1) : undefined;
    return upstream && upstream !== sentence ? `${sentence}: ${upstream}` : sentence;
  }
  return undefined;
}

/** When a limit is lifted, from the `X-RateLimit-Reset` a body quotes — a date (s or ms), not a delay. */
function resetOf(body: Json): string | undefined {
  const holder = isObject(body.error) ? body.error : body;
  const headers = isObject(holder.metadata) ? holder.metadata.headers : undefined;
  if (!isObject(headers)) return undefined;
  const name = Object.keys(headers).find((key) => key.toLowerCase() === "x-ratelimit-reset");
  const value = name === undefined ? Number.NaN : Number(headers[name]);
  const at = new Date(value < 1e11 ? value * 1000 : value);
  // Under a billion it is a delay in some unit, and nothing here says since when.
  if (!(value >= 1e9) || Number.isNaN(at.getTime())) return undefined;
  return `Resets ${at.toISOString().slice(0, 16).replace("T", " ")} UTC.`;
}

/**
 * The failure a JSON body describes, or undefined when this is not one.
 *
 * Only a body that is the whole input, or all that follows an HTTP status: JSON quoted in a
 * sentence ("Failed to parse the tool call: {…}") is what the sentence is about, not its wrapping.
 */
function describeJsonBody(input: string): string | undefined {
  const start = input.indexOf("{");
  if (start === -1) return undefined;
  const prefix = input.slice(0, start).trim();
  if (prefix !== "" && !/\b[45]\d\d\)?\s*:?$/.test(prefix)) return undefined;
  const body = parseObject(input.slice(start));
  const sentence = body && sentenceOf(body);
  if (!body || sentence === undefined) return undefined;
  const code = isObject(body.error) ? body.error.code : body.code;
  const status = typeof code === "number" && code >= 400 && code < 600 ? `${code}` : "";
  const lead = prefix === "" ? status : prefix.replace(/\s*:$/, "");
  const said = describeProviderError(sentence);
  const reset = resetOf(body);
  // "504" then "504 Gateway Time-out": as for a page, the code is not said twice.
  const repeated = lead === "" || said.startsWith(`${lead} `);
  return `${repeated ? "" : `${lead}: `}${said}${reset ? `${/[.!?]$/.test(said) ? "" : /\bhttps?:\S+$/.test(said) ? " —" : "."} ${reset}` : ""}`;
}

/**
 * One readable line for a provider failure.
 *
 * The status code a caller prefixed is kept, and dropped from the recovered text
 * when the page repeats it — "504 504 Gateway Time-out" says nothing twice.
 */
export function describeProviderError(raw: string): string {
  const input = raw?.trim() ?? "";
  if (input === "") return input;
  const described = describeJsonBody(input);
  if (described !== undefined) return described;
  // Untouched, at any length. A provider that writes prose is explaining itself,
  // and the explanation is the whole value of the bubble: a tool-call parser
  // quoting the 2 KB of model output it choked on is the diagnosis, not noise to
  // be capped — a 300-character cut lands mid-quote and hides the offending byte.
  // A pathologically long answer is information about the provider in its own
  // right, so it is shown rather than summarized away.
  if (!looksLikeMarkup(input)) return input;

  const start = input.search(/<\s*(!doctype|html|body|head|h[1-6]|p|div|title|center|pre)\b/i);
  const prefix = input.slice(0, start).trim();
  const recovered = textFromMarkup(input.slice(start));
  if (recovered === "") return prefix === "" ? input : prefix;

  const status = /^\d{3}$/.test(prefix) ? prefix : "";
  // "504" then "504 Gateway Time-out": the page already opens with the code.
  const body = status !== "" && recovered.startsWith(`${status} `) ? recovered.slice(status.length + 1) : recovered;
  const line = [status !== "" ? status : prefix, body].filter((part) => part !== "").join(" ");
  return line.length > MAX_RECOVERED_LENGTH ? `${line.slice(0, MAX_RECOVERED_LENGTH - 1).trimEnd()}…` : line;
}
