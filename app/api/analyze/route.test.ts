import { describe, expect, it } from "vitest";
import { POST } from "./route";
import { MAX_ANALYSIS_SOURCE_LENGTH } from "../../../lib/analysis/validation";

describe("POST /api/analyze", () => {
  it("returns validated deterministic analysis without cacheability", async () => {
    const request = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceText: "Build a website by March 31, 2027." }),
    });

    const response = await POST(request);
    const body = (await response.json()) as {
      analysis: { findings: { status: string; citations: { quote: string }[] }[] };
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(body.analysis.findings.some((finding) => finding.status === "confirmed")).toBe(
      true,
    );
    expect(
      body.analysis.findings
        .flatMap((finding) => finding.citations)
        .some((citation) => citation.quote === "March 31, 2027"),
    ).toBe(true);
  });

  it("rejects malformed, empty, oversized, and body-size-exceeding requests", async () => {
    const malformed = await POST(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        body: "{",
      }),
    );
    const empty = await POST(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        body: JSON.stringify({ sourceText: "   " }),
      }),
    );
    const oversized = await POST(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        body: JSON.stringify({
          sourceText: "x".repeat(MAX_ANALYSIS_SOURCE_LENGTH + 1),
        }),
      }),
    );
    const bodyLimit = await POST(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: {
          "Content-Length": String(MAX_ANALYSIS_SOURCE_LENGTH * 6 + 2_000),
        },
        body: "{}",
      }),
    );

    expect(malformed.status).toBe(400);
    expect(empty.status).toBe(400);
    expect(oversized.status).toBe(400);
    expect(bodyLimit.status).toBe(413);
  });
});
