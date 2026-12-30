import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SOURCE_TEXT_LENGTH } from "../../../lib/briefs/validation";

const mocks = vi.hoisted(() => ({
  getAuthContext: vi.fn(),
  briefsUpsert: vi.fn(),
  briefsDeleteEq: vi.fn(),
  findingsInsert: vi.fn(),
  citationsInsert: vi.fn(),
  questionsInsert: vi.fn(),
}));

vi.mock("../../../lib/supabase/auth-context", () => ({
  getAuthContext: mocks.getAuthContext,
}));

import { POST } from "./route";

const validId = "d6f4ec78-2db3-4c50-9bb6-82442752f62a";
const sampleSource = "Build a website by March 31, 2027.";
const sampleAnalysis = {
  findings: [
    {
      category: "Deliverable",
      content: "website",
      status: "confirmed" as const,
      citations: [{ quote: "website", start: 8, end: 15 }],
    },
    {
      category: "Target audience",
      content: "No target audience is specified.",
      status: "missing" as const,
      citations: [],
    },
  ],
  questions: [
    { text: "Who is the primary audience?", priority: 1 as const },
    { text: "Which pages are needed?", priority: 2 as const },
  ],
};

function setupAuthenticatedSupabase(options?: { duplicateBrief?: boolean }) {
  mocks.briefsUpsert.mockReturnValue({
    select: () => ({
      maybeSingle: () =>
        Promise.resolve({
          data: options?.duplicateBrief
            ? null
            : {
                id: validId,
                title: "Website",
                created_at: "2026-12-30T00:00:00Z",
                updated_at: "2026-12-30T00:00:00Z",
              },
          error: null,
        }),
    }),
  });
  mocks.briefsDeleteEq.mockResolvedValue({ error: null });
  mocks.findingsInsert.mockResolvedValue({ error: null });
  mocks.citationsInsert.mockResolvedValue({ error: null });
  mocks.questionsInsert.mockResolvedValue({ error: null });

  mocks.getAuthContext.mockResolvedValue({
    status: "authenticated",
    userId: "user-1",
    supabase: {
      from: (table: string) => {
        if (table === "briefs") {
          return {
            upsert: mocks.briefsUpsert,
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: {
                        id: validId,
                        title: "Website",
                        created_at: "2026-12-30T00:00:00Z",
                        updated_at: "2026-12-30T00:00:00Z",
                      },
                      error: null,
                    }),
                }),
              }),
            }),
            delete: () => ({
              eq: () => ({
                eq: mocks.briefsDeleteEq,
              }),
            }),
          };
        }
        if (table === "brief_findings") return { insert: mocks.findingsInsert };
        if (table === "brief_citations") return { insert: mocks.citationsInsert };
        if (table === "brief_questions") return { insert: mocks.questionsInsert };
        throw new Error(`Unexpected table: ${table}`);
      },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setupAuthenticatedSupabase();
});

describe("POST /api/briefs", () => {
  it("rejects cross-origin save requests before auth lookup", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({}),
      }),
    );

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getAuthContext).not.toHaveBeenCalled();
  });

  it("rejects oversized save payloads with 413", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          "Content-Length": String(MAX_SOURCE_TEXT_LENGTH * 6 + 130_000),
        },
        body: "{}",
      }),
    );

    expect(response.status).toBe(413);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("rejects malformed JSON with 400", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: "{bad",
      }),
    );

    expect(response.status).toBe(400);
  });

  it("persists brief, findings, citations, and questions for a complete analysis", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          id: validId,
          sourceText: sampleSource,
          title: "Website",
          analysis: sampleAnalysis,
        }),
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.findingsInsert).toHaveBeenCalledTimes(1);
    const findingRows = mocks.findingsInsert.mock.calls[0][0];
    expect(findingRows).toHaveLength(2);
    expect(findingRows[0]).toMatchObject({
      brief_id: validId,
      user_id: "user-1",
      category: "Deliverable",
      content: "website",
      status: "confirmed",
    });

    expect(mocks.citationsInsert).toHaveBeenCalledTimes(1);
    const citationRows = mocks.citationsInsert.mock.calls[0][0];
    expect(citationRows).toEqual([
      expect.objectContaining({
        finding_id: findingRows[0].id,
        brief_id: validId,
        user_id: "user-1",
        source_quote: "website",
        source_start: 8,
        source_end: 15,
      }),
    ]);

    expect(mocks.questionsInsert).toHaveBeenCalledTimes(1);
    const questionRows = mocks.questionsInsert.mock.calls[0][0];
    expect(questionRows).toEqual([
      expect.objectContaining({
        brief_id: validId,
        user_id: "user-1",
        question: "Who is the primary audience?",
        priority: 1,
        sort_order: 0,
      }),
      expect.objectContaining({
        brief_id: validId,
        user_id: "user-1",
        question: "Which pages are needed?",
        priority: 2,
        sort_order: 1,
      }),
    ]);
  });

  it("rolls back the brief row if saving child analysis records fails", async () => {
    mocks.questionsInsert.mockResolvedValueOnce({ error: { code: "23503" } });

    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          id: validId,
          sourceText: sampleSource,
          title: "Website",
          analysis: sampleAnalysis,
        }),
      }),
    );

    expect(response.status).toBe(500);
    expect(mocks.briefsDeleteEq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("does not duplicate child analysis records on idempotent retry", async () => {
    setupAuthenticatedSupabase({ duplicateBrief: true });

    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          id: validId,
          sourceText: sampleSource,
          title: "Website",
          analysis: sampleAnalysis,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.findingsInsert).not.toHaveBeenCalled();
    expect(mocks.citationsInsert).not.toHaveBeenCalled();
    expect(mocks.questionsInsert).not.toHaveBeenCalled();
  });
});
