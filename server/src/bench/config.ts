/**
 * One configuration under test: a model as it is actually served. This is the unit
 * `pi-outpost bench` ranks.
 *
 * The benchmark never runs a model, nor configures the server that does: it measures what is
 * deployed. Most often that is a model production already declares to pi (`production`); a
 * model nobody has declared yet is named by its endpoint (`endpoint`). What the server does —
 * its context length, its tool calls — is observed (target.ts), not declared here.
 */
import fs from "node:fs/promises";

export interface BenchConfig {
  /** Results key: one results file per configuration. Lowercase, digits, `.`, `_`, `-`. */
  id: string;
  /** The model as people name it in a ranking ("Gemma 4 31B"). */
  model: string;
  /** As served: "bf16", "fp8", "awq-int4"… Free text, reported as is. */
  quantization: string;
  /** What is known of how it is served. All optional: whoever benchmarks may not run the server. */
  serving?: {
    engine?: string;
    engineVersion?: string;
    hardware?: string;
    launch?: string;
  };
  /** A model already declared to pi, as production uses it. Exclusive with `endpoint`. */
  production?: {
    /** `<provider>/<model id>`, as in pi's `--model`. */
    model: string;
    /** The agent directory holding that models.json. Default: --pi-config's agentDir, else pi's own. */
    agentDir?: string;
  };
  /** A model nobody has declared yet: an OpenAI-compatible endpoint. Exclusive with `production`. */
  endpoint?: {
    /** Up to and including `/v1`. */
    baseUrl: string;
    /** The id the server answers to. */
    modelId: string;
    /** Literal, or `$NAME` for an environment variable. */
    apiKey?: string;
    /** pi's `compat` overrides for the openai-completions API. */
    compat?: Record<string, unknown>;
  };
  /** With `endpoint`: what pi plans with. Default: the server's own context length. */
  contextWindow?: number;
  maxTokens?: number;
  /** With `endpoint`: whether the model thinks. */
  reasoning?: boolean;
  /** With `endpoint`: merged into every request body. */
  samplingParams?: Record<string, unknown>;
}

const ID = /^[a-z0-9][a-z0-9._-]*$/;

function fail(file: string, message: string): never {
  throw new Error(`${file}: ${message}`);
}

function text(file: string, value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim() === "") fail(file, `"${name}" must be a non-empty string`);
  return value;
}

function optionalText(file: string, value: unknown, name: string): string | undefined {
  return value === undefined ? undefined : text(file, value, name);
}

function positive(file: string, value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) fail(file, `"${name}" must be a positive integer`);
  return value;
}

function object(file: string, value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(file, `"${name}" must be an object`);
  return value as Record<string, unknown>;
}

/** Checks a parsed configuration; every problem names its field, since the file is written by hand. */
export function parseConfig(raw: unknown, file = "configuration"): BenchConfig {
  const root = object(file, raw, "(the file)");
  const id = text(file, root.id, "id");
  if (!ID.test(id)) fail(file, `"id" may hold only lowercase letters, digits, ".", "_" and "-" (got "${id}")`);
  if ((root.production === undefined) === (root.endpoint === undefined)) {
    fail(file, 'give either "production" (a model declared to pi, as production uses it) or "endpoint" (a server URL and model id), not both');
  }
  const servingRaw = root.serving === undefined ? undefined : object(file, root.serving, "serving");
  const serving: NonNullable<BenchConfig["serving"]> = {};
  for (const key of ["engine", "engineVersion", "hardware", "launch"] as const) {
    const value = optionalText(file, servingRaw?.[key], `serving.${key}`);
    if (value !== undefined) serving[key] = value;
  }
  const base = {
    id,
    model: text(file, root.model, "model"),
    quantization: text(file, root.quantization, "quantization"),
    ...(servingRaw === undefined ? {} : { serving }),
  };
  if (root.production !== undefined) {
    const production = object(file, root.production, "production");
    const model = text(file, production.model, "production.model");
    if (!/^[^/]+\/.+$/.test(model)) fail(file, '"production.model" must be "<provider>/<model id>", as in pi\'s --model');
    for (const key of ["contextWindow", "maxTokens", "reasoning", "samplingParams"]) {
      if (root[key] !== undefined) fail(file, `"${key}" comes from the production declaration: remove it, or use "endpoint"`);
    }
    const agentDir = optionalText(file, production.agentDir, "production.agentDir");
    return { ...base, production: { model, ...(agentDir === undefined ? {} : { agentDir }) } };
  }
  const endpoint = object(file, root.endpoint, "endpoint");
  const baseUrl = text(file, endpoint.baseUrl, "endpoint.baseUrl");
  if (!/^https?:\/\/[^/]/.test(baseUrl)) fail(file, '"endpoint.baseUrl" must be an http:// or https:// address');
  if (root.reasoning !== undefined && typeof root.reasoning !== "boolean") fail(file, '"reasoning" must be true or false');
  const contextWindow = root.contextWindow === undefined ? undefined : positive(file, root.contextWindow, "contextWindow");
  const maxTokens = root.maxTokens === undefined ? undefined : positive(file, root.maxTokens, "maxTokens");
  if (maxTokens !== undefined && contextWindow !== undefined && maxTokens >= contextWindow) fail(file, '"maxTokens" must be smaller than "contextWindow"');
  const apiKey = optionalText(file, endpoint.apiKey, "endpoint.apiKey");
  const compat = endpoint.compat === undefined ? undefined : object(file, endpoint.compat, "endpoint.compat");
  const sampling = root.samplingParams === undefined ? undefined : object(file, root.samplingParams, "samplingParams");
  return {
    ...base,
    endpoint: {
      baseUrl: baseUrl.replace(/\/+$/, ""),
      modelId: text(file, endpoint.modelId, "endpoint.modelId"),
      ...(apiKey === undefined ? {} : { apiKey }),
      ...(compat === undefined ? {} : { compat }),
    },
    ...(contextWindow === undefined ? {} : { contextWindow }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
    ...(root.reasoning === undefined ? {} : { reasoning: root.reasoning as boolean }),
    ...(sampling === undefined ? {} : { samplingParams: sampling }),
  };
}

export async function loadConfig(file: string): Promise<BenchConfig> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    fail(file, error instanceof Error ? error.message : String(error));
  }
  return parseConfig(raw, file);
}

/** The provider the configuration is declared under, and selected by. */
export const PROVIDER = "bench";

/**
 * pi's models.json for an `endpoint` configuration, written into the trial's own agent directory.
 *
 * The two compat switches start off because vLLM, like most self-hosted servers, rejects the
 * `developer` role and `reasoning_effort` (docs/how-to.md § Use a local or self-hosted
 * model); a configuration turns them back on through `endpoint.compat`.
 */
export function endpointModelsJson(config: BenchConfig, contextWindow: number, maxTokens: number): Record<string, unknown> {
  const endpoint = config.endpoint!;
  return {
    providers: {
      [PROVIDER]: {
        baseUrl: endpoint.baseUrl,
        api: "openai-completions",
        apiKey: endpoint.apiKey ?? "EMPTY",
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false, ...endpoint.compat },
        models: [
          {
            id: endpoint.modelId,
            name: config.model,
            reasoning: config.reasoning ?? false,
            input: ["text"],
            contextWindow,
            maxTokens,
            ...(config.samplingParams ? { samplingParams: config.samplingParams } : {}),
          },
        ],
      },
    },
  };
}
