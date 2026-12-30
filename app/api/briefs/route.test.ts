import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SOURCE_TEXT_LENGTH } from "../../../lib/briefs/validation";

const mocks = vi.hoisted(() => ({
  getAuthContext: vi.fn(),
}));

vi.mock("../../../lib/supabase/auth-context", () => ({
  getAuthContext: mocks.getAuthContext,
}));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAuthContext.mockResolvedValue({
    status: "authenticated",
    userId: "user-1",
    supabase: {
      from: () => ({
        upsert: () => ({
          select: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: "d6f4ec78-2db3-4c50-9bb6-82442752f62a",
                  title: "Site",
                  created_at: "2026-12-30T00:00:00Z",
                  updated_at: "2026-12-30T00:00:00Z",
                },
                error: null,
              }),
          }),
        }),
      }),
    },
  });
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
          "Content-Length": String(MAX_SOURCE_TEXT_LENGTH * 6 + 4_000),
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

  it("saves valid same-origin brief with non-cacheable response", async () => {
    const response = await POST(
      new Request("http://localhost:3000/api/briefs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          id: "d6f4ec78-2db3-4c50-9bb6-82442752f62a",
          sourceText: "Build a website.",
          title: "Website",
        }),
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
