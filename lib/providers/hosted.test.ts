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

describe("runHostedProvider (Gemini)", () => {
  it("uses Gemini generateContent with structured JSON schema output and usageMetadata parsing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: "internal reasoning", thought: true },
                  { text: JSON.stringify(validAnalysis) },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 11 },
        }),
        { status: 200 },
      ),
    );

    const result = await runHostedProvider("gemini", "redacted text", fetcher);
    const init = fetcher.mock.calls[0][1];
    const requestBody = JSON.parse(String(init?.body));

    expect(fetcher.mock.calls[0][0]).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent",
    );
    expect(requestBody).toMatchObject({
      generationConfig: {
        maxOutputTokens: 2_048,
        responseMimeType: "application/json",
      },
    });
    expect(requestBody).not.toHaveProperty("store");
    expect(requestBody.generationConfig).toHaveProperty("responseJsonSchema");
    expect(result.usage).toEqual({ inputTokens: 9, outputTokens: 11 });
  });

  it("retries one transient 503 response on Gemini without switching providers", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: JSON.stringify(validAnalysis) }] } },
            ],
          }),
          { status: 200 },
        ),
      );

    await runHostedProvider("gemini", "redacted text", fetcher);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      fetcher.mock.calls.every(
        ([url]) =>
          url ===
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent",
      ),
    ).toBe(true);
  });

  it("does not retry Gemini rate-limit responses to preserve free-tier quota", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }));

    await expect(
      runHostedProvider("gemini", "redacted text", fetcher),
    ).rejects.toMatchObject<Partial<HostedProviderError>>({
      code: "rate_limited",
      status: 429,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("fails before network access when GEMINI_API_KEY is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const fetcher = vi.fn<typeof fetch>();

    await expect(
      runHostedProvider("gemini", "redacted text", fetcher),
    ).rejects.toMatchObject<Partial<HostedProviderError>>({
      code: "missing_api_key",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
