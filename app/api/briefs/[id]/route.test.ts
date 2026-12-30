import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAuthContext: vi.fn(),
  eqCalls: [] as { table: string; column: string; value: string }[],
}));

vi.mock("../../../../lib/supabase/auth-context", () => ({
  getAuthContext: mocks.getAuthContext,
}));

import { GET } from "./route";

const briefId = "d6f4ec78-2db3-4c50-9bb6-82442752f62a";

function createQueryStub(table: string, result: { data: unknown; error: null | { code: string } }) {
  const chain = {
    select: () => chain,
    eq: (column: string, value: string) => {
      mocks.eqCalls.push({ table, column, value });
      return chain;
    },
    order: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
  };
  return chain;
}

function setupSupabaseForUser(userId: string, ownerUserId: string) {
  const ownsBrief = userId === ownerUserId;
  mocks.getAuthContext.mockResolvedValue({
    status: "authenticated",
    userId,
    supabase: {
      from: (table: string) => {
        if (table === "briefs") {
          return createQueryStub(table, {
            data: ownsBrief
              ? {
                  id: briefId,
                  title: "Acme Website",
                  source_text: "Build a website by March 31, 2027.",
                  created_at: "2026-12-30T00:00:00Z",
                  updated_at: "2026-12-30T00:00:00Z",
                }
              : null,
            error: null,
          });
        }
        if (table === "brief_findings") {
          return createQueryStub(table, {
            data: ownsBrief
              ? [
                  {
                    id: "f-1",
                    category: "Deliverable",
                    content: "website",
                    status: "confirmed",
                    created_at: "2026-12-30T00:00:00Z",
                  },
                  {
                    id: "f-2",
                    category: "Target audience",
                    content: "No target audience is specified.",
                    status: "missing",
                    created_at: "2026-12-30T00:00:01Z",
                  },
                ]
              : [],
            error: null,
          });
        }
        if (table === "brief_citations") {
          return createQueryStub(table, {
            data: ownsBrief
              ? [
                  {
                    finding_id: "f-1",
                    source_quote: "website",
                    source_start: 8,
                    source_end: 15,
                    created_at: "2026-12-30T00:00:00Z",
                  },
                ]
              : [],
            error: null,
          });
        }
        if (table === "brief_questions") {
          return createQueryStub(table, {
            data: ownsBrief
              ? [
                  { question: "Who is the primary audience?", priority: 1, sort_order: 0 },
                  { question: "Which pages are required?", priority: 2, sort_order: 1 },
                ]
              : [],
            error: null,
          });
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.eqCalls.length = 0;
});

describe("GET /api/briefs/[id]", () => {
  it("returns the saved brief along with its findings, citations, and questions", async () => {
    setupSupabaseForUser("user-owner", "user-owner");

    const response = await GET(
      new Request(`http://localhost:3000/api/briefs/${briefId}`),
      { params: Promise.resolve({ id: briefId }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(body).toEqual({
      brief: {
        id: briefId,
        title: "Acme Website",
        source_text: "Build a website by March 31, 2027.",
        created_at: "2026-12-30T00:00:00Z",
        updated_at: "2026-12-30T00:00:00Z",
      },
      analysis: {
        findings: [
          {
            category: "Deliverable",
            content: "website",
            status: "confirmed",
            citations: [{ quote: "website", start: 8, end: 15 }],
          },
          {
            category: "Target audience",
            content: "No target audience is specified.",
            status: "missing",
            citations: [],
          },
        ],
        questions: [
          { text: "Who is the primary audience?", priority: 1 },
          { text: "Which pages are required?", priority: 2 },
        ],
      },
    });
    expect(
      mocks.eqCalls.filter((call) => call.column === "user_id" && call.value === "user-owner"),
    ).toHaveLength(4);
  });

  it("denies access with 404 when another user requests someone else's brief", async () => {
    setupSupabaseForUser("user-other", "user-owner");

    const response = await GET(
      new Request(`http://localhost:3000/api/briefs/${briefId}`),
      { params: Promise.resolve({ id: briefId }) },
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.eqCalls).toContainEqual({
      table: "briefs",
      column: "user_id",
      value: "user-other",
    });
  });
});
