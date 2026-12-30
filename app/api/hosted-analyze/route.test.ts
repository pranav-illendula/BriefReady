import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isConfigured: vi.fn(),
  runProvider: vi.fn(),
  redact: vi.fn(),
  reserve: vi.fn(),
  record: vi.fn(),
}));

vi.mock("../../../lib/providers/hosted", () => ({
  isHostedProviderConfigured: mocks.isConfigured,
  runHostedProvider: mocks.runProvider,
  HostedProviderError: class HostedProviderError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  },
}));
vi.mock("../../../lib/pii/hosted-redaction", () => ({
  redactHostedText: mocks.redact,
}));
vi.mock("../../../lib/supabase/hosted-quota", () => ({
  reserveHostedAIRequest: mocks.reserve,
  recordHostedAIUsage: mocks.record,
}));

import { POST } from "./route";

function makeRequest(body: unknown, origin: string | null = "http://localhost") {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin !== null) headers.Origin = origin;
  return new Request("http://localhost/api/hosted-analyze", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function redacted(sourceText: string) {
  return {
    status: "redacted",
    text: sourceText,
    redactionCounts: {},
    disclosure: "best-effort",
    unchangedSegments: [
      {
        transformedStart: 0,
        transformedEnd: sourceText.length,
        sourceStart: 0,
        sourceEnd: sourceText.length,
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isConfigured.mockReturnValue(true);
  mocks.redact.mockImplementation(redacted);
  mocks.reserve.mockResolvedValue("allowed");
  mocks.record.mockResolvedValue(undefined);
  mocks.runProvider.mockResolvedValue({
    output: {
      findings: [
        {
          category: "Deliverable",
          content: "website",
          status: "confirmed",
          citations: [{ quote: "website", start: 8, end: 15 }],
        },
      ],
      questions: [],
    },
    usage: { inputTokens: 10, outputTokens: 12 },
  });
});

describe("POST /api/hosted-analyze", () => {
  it("blocks cross-origin and missing-Origin requests before scanning or reserving quota", async () => {
    const crossOrigin = await POST(
      makeRequest(
        {
          sourceText: "Build a website.",
          provider: "gemini",
          hostedConsent: true,
          unredactedConsent: false,
        },
        "https://evil.example",
      ),
    );
    const missingOrigin = await POST(
      makeRequest(
        {
          sourceText: "Build a website.",
          provider: "gemini",
          hostedConsent: true,
          unredactedConsent: false,
        },
        null,
      ),
    );

    expect(crossOrigin.status).toBe(403);
    expect(missingOrigin.status).toBe(403);
    expect(mocks.redact).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.runProvider).not.toHaveBeenCalled();
  });

  it("does not scan, reserve quota, or call a provider without consent", async () => {
    const response = await POST(
      makeRequest({
        sourceText: "Build a website.",
        provider: "gemini",
        hostedConsent: false,
        unredactedConsent: false,
      }),
    );

    expect(response.status).toBe(403);
    expect(mocks.redact).not.toHaveBeenCalled();
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.runProvider).not.toHaveBeenCalled();
  });

  it("requires separate consent if PII scanning fails and sends nothing beforehand", async () => {
    mocks.redact.mockReturnValue({
      status: "scanner-unavailable",
      requiresAdditionalConsent: true,
    });

    const response = await POST(
      makeRequest({
        sourceText: "Build a website.",
        provider: "gemini",
        hostedConsent: true,
        unredactedConsent: false,
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(428);
    expect(body).toMatchObject({ requiresAdditionalConsent: true });
    expect(body).not.toHaveProperty("sourceText");
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.runProvider).not.toHaveBeenCalled();
  });

  it("passes original text only after the additional unredacted consent", async () => {
    mocks.redact.mockReturnValue({
      status: "scanner-unavailable",
      requiresAdditionalConsent: true,
    });

    const response = await POST(
      makeRequest({
        sourceText: "Build a website.",
        provider: "gemini",
        hostedConsent: true,
        unredactedConsent: true,
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.runProvider).toHaveBeenCalledWith("gemini", "Build a website.");
    expect(body).toMatchObject({ mode: "hosted", disclosure: "unredacted" });
  });

  it("rejects removed or unsupported providers before scanning or network calls", async () => {
    const response = await POST(
      makeRequest({
        sourceText: "Build a website.",
        provider: "openai",
        hostedConsent: true,
        unredactedConsent: false,
      }),
    );

    expect(response.status).toBe(400);
    expect(mocks.redact).not.toHaveBeenCalled();
    expect(mocks.runProvider).not.toHaveBeenCalled();
  });

  it("sends Gemini the redacted request and validates output", async () => {
    const response = await POST(
      makeRequest({
        sourceText: "Build a website.",
        provider: "gemini",
        hostedConsent: true,
        unredactedConsent: false,
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.runProvider).toHaveBeenCalledWith("gemini", "Build a website.");
    expect(mocks.record).toHaveBeenCalledWith(expect.any(Request), 10, 12);
    expect(body).toMatchObject({
      mode: "hosted",
      provider: "gemini",
      disclosure: "redacted",
      analysis: {
        findings: [{ status: "confirmed", citations: [{ quote: "website", start: 8, end: 15 }] }],
      },
    });
  });

  it("uses deterministic analysis when the provider is unavailable", async () => {
    mocks.runProvider.mockRejectedValue(new Error("upstream unavailable"));

    const response = await POST(
      makeRequest({
        sourceText: "Build a website.",
        provider: "gemini",
        hostedConsent: true,
        unredactedConsent: false,
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.mode).toBe("deterministic-fallback");
    expect(body.analysis.findings.some((finding: { status: string }) => finding.status === "confirmed")).toBe(true);
    expect(mocks.runProvider).toHaveBeenCalledTimes(1);
    expect(mocks.runProvider).toHaveBeenCalledWith("gemini", "Build a website.");
  });
});
