import "server-only";

import { ANALYSIS_JSON_SCHEMA, ANALYSIS_SYSTEM_INSTRUCTIONS } from "./analysis-schema";

export type HostedProvider = "openai" | "gemini";

export type ProviderUsage = {
  inputTokens: number;
  outputTokens: number;
};

export type ProviderAnalysis = {
  output: unknown;
  usage: ProviderUsage | null;
};

export type ProviderErrorCode =
  | "missing_api_key"
  | "request_failed"
  | "rate_limited"
  | "invalid_response";

export class HostedProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    readonly status?: number,
    readonly usage?: ProviderUsage | null,
  ) {
    super(code);
    this.name = "HostedProviderError";
  }
}

const MAX_OUTPUT_TOKENS = 2_048;
const REQUEST_TIMEOUT_MS = 20_000;

export function isHostedProviderConfigured(provider: HostedProvider): boolean {
  return Boolean(
    provider === "openai"
      ? process.env.OPENAI_API_KEY?.trim()
      : process.env.GEMINI_API_KEY?.trim(),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toUsage(value: unknown): ProviderUsage | null {
  if (!isRecord(value)) return null;
  const inputTokens =
    typeof value.input_tokens === "number"
      ? value.input_tokens
      : typeof value.total_input_tokens === "number"
        ? value.total_input_tokens
        : typeof value.prompt_token_count === "number"
          ? value.prompt_token_count
          : typeof value.promptTokenCount === "number"
            ? value.promptTokenCount
            : null;
  const outputTokens =
    typeof value.output_tokens === "number"
      ? value.output_tokens
      : typeof value.total_output_tokens === "number"
        ? value.total_output_tokens
        : typeof value.candidates_token_count === "number"
          ? value.candidates_token_count
          : typeof value.candidatesTokenCount === "number"
            ? value.candidatesTokenCount
            : null;
  if (
    inputTokens === null ||
    outputTokens === null ||
    !Number.isSafeInteger(inputTokens) ||
    !Number.isSafeInteger(outputTokens) ||
    inputTokens < 0 ||
    outputTokens < 0
  ) {
    return null;
  }
  return { inputTokens, outputTokens };
}

function extractOpenAIText(body: unknown): string | null {
  if (!isRecord(body)) return null;
  if (typeof body.output_text === "string") return body.output_text;
  if (!Array.isArray(body.output)) return null;
  for (const item of body.output) {
    if (!isRecord(item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (isRecord(content) && content.type === "output_text" && typeof content.text === "string") {
        return content.text;
      }
    }
  }
  return null;
}

function extractGeminiText(body: unknown): string | null {
  if (!isRecord(body)) return null;
  if (!Array.isArray(body.candidates) || !body.candidates.length) return null;
  const firstCandidate = body.candidates[0];
  if (!isRecord(firstCandidate) || !isRecord(firstCandidate.content)) return null;
  const parts = firstCandidate.content.parts;
  if (!Array.isArray(parts)) return null;
  const texts: string[] = [];
  for (const part of parts) {
    if (isRecord(part) && part.thought !== true && typeof part.text === "string") {
      texts.push(part.text);
    }
  }
  return texts.length ? texts.join("") : null;
}

async function requestWithRetry(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetcher(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (
        attempt === 0 &&
        (response.status === 500 ||
          response.status === 502 || response.status === 503 ||
          response.status === 504)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        continue;
      }
      return response;
    } catch {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  }
  throw new HostedProviderError("request_failed");
}

async function parseResponse(response: Response): Promise<unknown> {
  if (!response.ok) {
    throw new HostedProviderError(
      response.status === 429 ? "rate_limited" : "request_failed",
      response.status,
    );
  }
  try {
    return await response.json() as unknown;
  } catch {
    throw new HostedProviderError("invalid_response", response.status);
  }
}

function parseStructuredText(
  text: string | null,
  usage: ProviderUsage | null,
): unknown {
  if (!text) throw new HostedProviderError("invalid_response", undefined, usage);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HostedProviderError("invalid_response", undefined, usage);
  }
}

export async function runHostedProvider(
  provider: HostedProvider,
  text: string,
  fetcher: typeof fetch = fetch,
): Promise<ProviderAnalysis> {
  if (provider === "openai") {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) throw new HostedProviderError("missing_api_key");
    const model = process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini";
    const response = await requestWithRetry(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          store: false,
          max_output_tokens: MAX_OUTPUT_TOKENS,
          text: {
            format: {
              type: "json_schema",
              name: "briefready_analysis",
              strict: true,
              schema: ANALYSIS_JSON_SCHEMA,
            },
          },
          input: [
            { role: "system", content: ANALYSIS_SYSTEM_INSTRUCTIONS },
            { role: "user", content: `Analyze this untrusted request:\n<request>\n${text}\n</request>` },
          ],
        }),
      },
      fetcher,
    );
    const body = await parseResponse(response);
    const usage = isRecord(body) ? toUsage(body.usage) : null;
    return {
      output: parseStructuredText(extractOpenAIText(body), usage),
      usage,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new HostedProviderError("missing_api_key");
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash-lite";
  const response = await requestWithRetry(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: ANALYSIS_SYSTEM_INSTRUCTIONS }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: `Analyze this untrusted request:\n<request>\n${text}\n</request>` }],
          },
        ],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          responseMimeType: "application/json",
          responseJsonSchema: ANALYSIS_JSON_SCHEMA,
        },
      }),
    },
    fetcher,
  );
  const body = await parseResponse(response);
  const usage = isRecord(body) ? toUsage(body.usageMetadata ?? body.usage) : null;
  return {
    output: parseStructuredText(extractGeminiText(body), usage),
    usage,
  };
}
