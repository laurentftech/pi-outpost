/**
 * The model a trial talks to, and what the server behind it does — observed, never required.
 *
 * The benchmark measures deployments as they are. Whoever runs the benchmark usually cannot
 * change the server: its context length, whether it returns tool calls as structured calls,
 * which gateway sits in front of it. So these are read from the server and recorded with every
 * result; a deployment that lacks something is measured lacking it, which is the answer to the
 * question "how does this model do for us".
 *
 * Two ways to name the model:
 *  - `production`: a model already declared in a pi agent directory's models.json — the one the
 *    pi-outpost in service uses. The trial gets a copy of that models.json (and auth.json), so it
 *    runs with exactly the declaration users have: compat switches, headers, limits, keys.
 *  - `endpoint`: an OpenAI-compatible URL and model id, for a model nobody has declared yet.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { type BenchConfig, endpointModelsJson, PROVIDER } from "./config.ts";

export interface Target {
  /** What `--model` is given: `<provider>/<model id>`. */
  model: string;
  /** Where the OpenAI-compatible API is, for the probe; undefined when the API is another one. */
  baseUrl?: string;
  modelId: string;
  /** Files written into each trial's own agent directory, by name. */
  agentFiles: Record<string, string>;
  /** What pi plans with, as declared to it. */
  contextWindow?: number;
  maxTokens?: number;
}

/** What the server showed of itself. Recorded with every result. */
export interface Observed {
  /** The server's own context length (vLLM reports `max_model_len` in /models). */
  maxModelLen?: number;
  /**
   * Asked to call a tool: "structured" — a real tool call, which pi can run; "as-text" — the call
   * written as text, which pi cannot run; "none" — no call; "error" — the request failed.
   */
  toolCalls: "structured" | "as-text" | "none" | "error" | "not-probed";
}

export interface Prepared {
  ok: boolean;
  /** What to tell the person running the benchmark, one line each. */
  lines: string[];
  target?: Target;
  observed: Observed;
}

/**
 * A key or header value as pi resolves it: `$NAME`, `${NAME}`, `$$` for `$`, a literal. A
 * `!command` is pi's to run at request time; the probe goes without it.
 */
export function resolveSecret(value: unknown, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (typeof value !== "string" || value === "" || value.startsWith("!")) return undefined;
  if (value.startsWith("$!")) return value.slice(1);
  return value.replace(/\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, braced?: string, bare?: string) =>
    match === "$$" ? "$" : (env[(braced ?? bare)!] ?? ""),
  );
}

interface Declared {
  baseUrl?: string;
  api?: string;
  apiKey?: unknown;
  headers?: Record<string, unknown>;
}

/** The model as production declares it, read from `<agentDir>/models.json`. */
async function productionTarget(spec: NonNullable<BenchConfig["production"]>, agentDir: string): Promise<{ target: Target; headers: Record<string, string>; api?: string }> {
  const slash = spec.model.indexOf("/");
  const provider = spec.model.slice(0, slash);
  const modelId = spec.model.slice(slash + 1);
  const file = path.join(agentDir, "models.json");
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch {
    throw new Error(`${file} cannot be read: "production.agentDir" must be the agent directory whose models.json declares ${spec.model}`);
  }
  let models: { providers?: Record<string, Declared & { models?: (Declared & { id?: string; contextWindow?: number; maxTokens?: number })[] }> };
  try {
    models = JSON.parse(text) as typeof models;
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const declared = models.providers?.[provider];
  if (!declared) {
    const known = Object.keys(models.providers ?? {}).join(", ") || "none";
    throw new Error(`${file} declares no provider "${provider}" (it declares: ${known})`);
  }
  const entry = declared.models?.find((model) => model.id === modelId);
  if (!entry) {
    const known = (declared.models ?? []).map((model) => model.id).join(", ") || "none";
    throw new Error(`provider "${provider}" in ${file} declares no model "${modelId}" (it declares: ${known})`);
  }
  const agentFiles: Record<string, string> = { "models.json": text };
  // Keys stored by /login live here; the trial needs them exactly as production does.
  const auth = await fs.readFile(path.join(agentDir, "auth.json"), "utf8").catch(() => undefined);
  if (auth !== undefined) agentFiles["auth.json"] = auth;
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...declared.headers, ...entry.headers })) {
    const resolved = resolveSecret(value);
    if (resolved) headers[name] = resolved;
  }
  const key = resolveSecret(declared.apiKey);
  if (key) headers.authorization ??= `Bearer ${key}`;
  return {
    target: {
      model: spec.model,
      baseUrl: (entry.baseUrl ?? declared.baseUrl)?.replace(/\/+$/, ""),
      modelId,
      agentFiles,
      ...(entry.contextWindow ? { contextWindow: entry.contextWindow } : {}),
      ...(entry.maxTokens ? { maxTokens: entry.maxTokens } : {}),
    },
    headers,
    api: entry.api ?? declared.api,
  };
}

const PROBE_TOOL = {
  type: "function",
  function: {
    name: "get_time",
    description: "Returns the current local time in a city.",
    parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
  },
};

async function probeToolCalls(baseUrl: string, modelId: string, headers: Record<string, string>, fetchImpl: typeof fetch): Promise<{ toolCalls: Observed["toolCalls"]; detail?: string }> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "user", content: "Quelle heure est-il à Paris ? Utilise l'outil." }],
        tools: [PROBE_TOOL],
        tool_choice: "auto",
        max_tokens: 1024,
      }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (error) {
    return { toolCalls: "error", detail: error instanceof Error ? error.message : String(error) };
  }
  if (!response.ok) return { toolCalls: "error", detail: `${response.status} ${(await response.text().catch(() => "")).slice(0, 300)}` };
  const body = (await response.json().catch(() => ({}))) as { choices?: { message?: { content?: string | null; tool_calls?: unknown[] } }[] };
  const message = body.choices?.[0]?.message;
  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return { toolCalls: "structured" };
  if (typeof message?.content === "string" && message.content.includes("get_time")) return { toolCalls: "as-text" };
  return { toolCalls: "none" };
}

/**
 * Resolves the configuration to the model trials use, and observes the server. It stops only
 * when nothing could run: the model is not declared, the server does not answer or refuses the
 * key, or it serves other models. Everything else is reported and recorded.
 */
export async function prepareTarget(config: BenchConfig, options: { agentDir?: string; fetchImpl?: typeof fetch } = {}): Promise<Prepared> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const lines: string[] = [];
  let baseUrl: string | undefined;
  let modelId: string;
  let headers: Record<string, string> = {};
  let api: string | undefined = "openai-completions";
  let production: Target | undefined;
  if (config.production) {
    const agentDir = config.production.agentDir ?? options.agentDir ?? getAgentDir();
    try {
      const found = await productionTarget(config.production, agentDir);
      production = found.target;
      headers = found.headers;
      api = found.api;
    } catch (error) {
      return { ok: false, lines: [error instanceof Error ? error.message : String(error)], observed: { toolCalls: "not-probed" } };
    }
    lines.push(`${config.production.model} as declared in ${path.join(agentDir, "models.json")}`);
    baseUrl = production.baseUrl;
    modelId = production.modelId;
  } else {
    const endpoint = config.endpoint!;
    baseUrl = endpoint.baseUrl;
    modelId = endpoint.modelId;
    const key = resolveSecret(endpoint.apiKey);
    if (key && key !== "EMPTY") headers = { authorization: `Bearer ${key}` };
  }

  const observed: Observed = { toolCalls: "not-probed" };
  if (baseUrl && (api === undefined || api === "openai-completions")) {
    const listing = await fetchImpl(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(15_000) }).catch((error: Error) => error);
    if (listing instanceof Error) return { ok: false, lines: [...lines, `${baseUrl} does not answer: ${listing.message}`], observed };
    if (listing.status === 401 || listing.status === 403) {
      return { ok: false, lines: [...lines, `${baseUrl}/models refused the key (${listing.status}): check the key this configuration uses`], observed };
    }
    if (listing.ok) {
      const served = ((await listing.json().catch(() => ({}))) as { data?: { id?: string; max_model_len?: number }[] }).data ?? [];
      const entry = served.find((model) => model.id === modelId);
      if (served.length > 0 && !entry) {
        return { ok: false, lines: [...lines, `the server does not serve "${modelId}"; it serves: ${served.map((model) => model.id).join(", ")}`], observed };
      }
      lines.push(`the server serves ${modelId}`);
      if (typeof entry?.max_model_len === "number") observed.maxModelLen = entry.max_model_len;
    } else {
      // A gateway may not list its models; the chat request below says whether the model answers.
      lines.push(`${baseUrl}/models answered ${listing.status}: the server's context length is unknown`);
    }
    const probe = await probeToolCalls(baseUrl, modelId, headers, fetchImpl);
    observed.toolCalls = probe.toolCalls;
    if (probe.toolCalls === "error") return { ok: false, lines: [...lines, `the model does not answer a chat request: ${probe.detail}`], observed };
    lines.push(
      probe.toolCalls === "structured"
        ? "tool calls: structured, as pi needs them"
        : `tool calls: ${probe.toolCalls === "as-text" ? "written as text" : "none"} when asked for one. pi cannot run such calls, so on this deployment the agent cannot use its tools; the tasks will measure that. (On vLLM, whoever runs the server enables them with --enable-auto-tool-choice and the model's --tool-call-parser.)`,
    );
  } else {
    lines.push(`not probed: ${baseUrl ? `the API is ${api}` : "the declaration names no baseUrl"}`);
  }

  let target: Target;
  if (production) {
    target = production;
  } else {
    const contextWindow = config.contextWindow ?? observed.maxModelLen;
    if (contextWindow === undefined) {
      return { ok: false, lines: [...lines, 'the server does not report its context length: set "contextWindow" in the configuration'], observed };
    }
    const maxTokens = config.maxTokens ?? Math.min(8192, Math.floor(contextWindow / 4));
    target = {
      model: `${PROVIDER}/${modelId}`,
      baseUrl,
      modelId,
      agentFiles: { "models.json": JSON.stringify(endpointModelsJson(config, contextWindow, maxTokens), null, 2) },
      contextWindow,
      maxTokens,
    };
  }
  if (target.contextWindow !== undefined) {
    lines.push(`pi plans with ${target.contextWindow} tokens of context${observed.maxModelLen !== undefined ? `, the server accepts ${observed.maxModelLen}` : ""}`);
    if (observed.maxModelLen !== undefined && target.contextWindow > observed.maxModelLen) {
      lines.push("a turn that grows past the server's length fails here as it would in production; that is part of the result");
    }
  }
  return { ok: true, lines, target, observed };
}
