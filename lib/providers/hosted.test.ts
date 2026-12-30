import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  HostedProviderError,
  runHostedProvider,
} from "./hosted";

afterEach(() => {
  vi.unstubAllEnvs();
});

const validAnalysis = {
  findings: [],
  questions: [],
};

describe("runHostedProvider", () => {
  it("uses OpenAI Responses with strict JSON output and no stored response", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          output_text: JSON.stringify(validAnalysis),
          usage: { input_tokens: 8, output_tokens: 12 },
        }),
        { status: 200 },
      ),
    );

    const result = await runHostedProvider("openai", "redacted text", fetcher);
    const init = fetcher.mock.calls[0][1];
    const requestBody = JSON.parse(String(init?.body));

    expect(fetcher.mock.calls[0][0]).toBe("https://api.openai.com/v1/responses");
    expect(requestBody).toMatchObject({
      model: "gpt-4.1-mini",
      store: false,
      text: { format: { type: "json_schema", strict: true } },
    });
    expect(JSON.stringify(requestBody)).toContain("redacted text");
    expect(result).toEqual({
      output: validAnalysis,
      usage: { inputTokens: 8, outputTokens: 12 },
    });
  });

  it("uses Gemini Interactions with structured output and bounded generation", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          output_text: JSON.stringify(validAnalysis),
          usage: { input_tokens: 9, output_tokens: 11 },
        }),
        { status: 200 },
      ),
    );

    const result = await runHostedProvider("gemini", "redacted text", fetcher);
    const init = fetcher.mock.calls[0][1];
    const requestBody = JSON.parse(String(init?.body));

    expect(fetcher.mock.calls[0][0]).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    expect(requestBody).toMatchObject({
      model: "gemini-2.5-flash-lite",
      store: false,
      response_format: { mime_type: "application/json" },
      generation_config: { max_output_tokens: 2_048 },
    });
    expect(result.usage).toEqual({ inputTokens: 9, outputTokens: 11 });
  });

  it("retries one transient provider response, but does not switch providers", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ output_text: JSON.stringify(validAnalysis) }),
          { status: 200 },
        ),
      );

    await runHostedProvider("openai", "redacted text", fetcher);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.every(([url]) => url === "https://api.openai.com/v1/responses")).toBe(true);
  });

  it("fails before network access when the selected provider key is missing", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const fetcher = vi.fn<typeof fetch>();

    await expect(
      runHostedProvider("openai", "redacted text", fetcher),
    ).rejects.toMatchObject<Partial<HostedProviderError>>({
      code: "missing_api_key",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
