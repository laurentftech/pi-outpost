/**
 * One configuration under test: a model as it is actually served — its weights, its
 * quantization, the engine and machine serving it. This is the unit `pi-outpost bench` ranks.
 *
 * The benchmark never runs a model itself. It talks to an OpenAI-compatible endpoint
 * (vLLM, typically) wherever it is: a reference machine, a larger one for the models that
 * do not fit there, a colleague's. So nothing here assumes a local GPU, and the hardware
 * is declared, not detected: nothing can see the machine behind a URL.
 */
import fs from "node:fs/promises";

export interface BenchConfig {
  /** Results key: one results file per configuration. Lowercase, digits, `.`, `_`, `-`. */
  id: string;
  /** The model as people name it in a ranking ("Gemma 4 31B"). */
  model: string;
  /** As served: "bf16", "fp8", "awq-int4"… Free text, reported as is. */
  quantization: string;
  serving: {
    /** "vllm", or any server speaking the OpenAI chat-completions API. */
    engine: string;
    engineVersion?: string;
    /** Declared, e.g. "A100 80GB". */
    hardware: string;
    /** The exact launch command: its tool-call parser and context length change the score. */
    launch?: string;
  };
  endpoint: {
    /** Up to and including `/v1`. */
    baseUrl: string;
    /** The id the server answers to (`vllm serve <id>`, or its `--served-model-name`). */
    modelId: string;
    /** Literal, or `$NAME` for an environment variable. Defaults to "EMPTY" (vLLM without `--api-key`). */
    apiKey?: string;
    /** pi's `compat` overrides for the openai-completions API. */
    compat?: Record<string, unknown>;
  };
  /** What pi plans with: keep both at or under the server's own context length. */
  contextWindow: number;
  maxTokens: number;
  /** Whether the model thinks. */
  reasoning?: boolean;
  /** Merged into every request body (temperature, top_p…). Recorded with each result. */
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
  const serving = object(file, root.serving, "serving");
  const endpoint = object(file, root.endpoint, "endpoint");
  const baseUrl = text(file, endpoint.baseUrl, "endpoint.baseUrl");
  if (!/^https?:\/\/[^/]/.test(baseUrl)) fail(file, '"endpoint.baseUrl" must be an http:// or https:// address');
  if (root.reasoning !== undefined && typeof root.reasoning !== "boolean") fail(file, '"reasoning" must be true or false');
  const contextWindow = positive(file, root.contextWindow, "contextWindow");
  const maxTokens = positive(file, root.maxTokens, "maxTokens");
  if (maxTokens >= contextWindow) fail(file, '"maxTokens" must be smaller than "contextWindow"');
  const engineVersion = optionalText(file, serving.engineVersion, "serving.engineVersion");
  const launch = optionalText(file, serving.launch, "serving.launch");
  const apiKey = optionalText(file, endpoint.apiKey, "endpoint.apiKey");
  const compat = endpoint.compat === undefined ? undefined : object(file, endpoint.compat, "endpoint.compat");
  const sampling = root.samplingParams === undefined ? undefined : object(file, root.samplingParams, "samplingParams");
  return {
    id,
    model: text(file, root.model, "model"),
    quantization: text(file, root.quantization, "quantization"),
    serving: {
      engine: text(file, serving.engine, "serving.engine"),
      ...(engineVersion === undefined ? {} : { engineVersion }),
      hardware: text(file, serving.hardware, "serving.hardware"),
      ...(launch === undefined ? {} : { launch }),
    },
    endpoint: {
      baseUrl: baseUrl.replace(/\/+$/, ""),
      modelId: text(file, endpoint.modelId, "endpoint.modelId"),
      ...(apiKey === undefined ? {} : { apiKey }),
      ...(compat === undefined ? {} : { compat }),
    },
    contextWindow,
    maxTokens,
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
 * pi's models.json for this configuration, written into the trial's own agent directory.
 *
 * The two compat switches start off because vLLM, like most self-hosted servers, rejects the
 * `developer` role and `reasoning_effort` (docs/how-to.md § Use a local or self-hosted
 * model); a configuration turns them back on through `endpoint.compat`.
 */
export function modelsJson(config: BenchConfig): Record<string, unknown> {
  return {
    providers: {
      [PROVIDER]: {
        baseUrl: config.endpoint.baseUrl,
        api: "openai-completions",
        apiKey: config.endpoint.apiKey ?? "EMPTY",
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false, ...config.endpoint.compat },
        models: [
          {
            id: config.endpoint.modelId,
            name: config.model,
            reasoning: config.reasoning ?? false,
            input: ["text"],
            contextWindow: config.contextWindow,
            maxTokens: config.maxTokens,
            ...(config.samplingParams ? { samplingParams: config.samplingParams } : {}),
          },
        ],
      },
    },
  };
}
