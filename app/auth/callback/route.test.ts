import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  createServerClient: vi.fn(),
}));

vi.mock("../../../lib/supabase/config", () => ({
  getSupabaseConfig: mocks.getConfig,
}));
vi.mock("../../../lib/supabase/server", () => ({
  createSupabaseServerClient: mocks.createServerClient,
}));

import { GET } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfig.mockReturnValue({ status: "missing" });
});

describe("GET /auth/callback", () => {
  it("blocks external, protocol-relative, backslash, and control-character open redirects", async () => {
    for (const next of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
    ]) {
      const response = await GET(
        new NextRequest(
          `http://localhost:3000/auth/callback?error=access_denied&next=${encodeURIComponent(next)}`,
        ),
      );
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/?auth_error=google_sign_in_cancelled",
      );
    }
  });

  it("preserves safe internal relative paths including query parameters", async () => {
    const plain = await GET(
      new NextRequest(
        "http://localhost:3000/auth/callback?next=%2Fsafe-path",
      ),
    );
    expect(plain.status).toBe(307);
    expect(plain.headers.get("location")).toBe(
      "http://localhost:3000/safe-path?auth_error=missing_auth_code",
    );

    const withQuery = await GET(
      new NextRequest(
        `http://localhost:3000/auth/callback?next=${encodeURIComponent("/safe-path?tab=briefs")}`,
      ),
    );
    expect(withQuery.status).toBe(307);
    expect(withQuery.headers.get("location")).toBe(
      "http://localhost:3000/safe-path?tab=briefs&auth_error=missing_auth_code",
    );
  });

  it("reports missing auth code and unconfigured Supabase safely", async () => {
    const missingCode = await GET(
      new NextRequest("http://localhost:3000/auth/callback"),
    );
    expect(missingCode.headers.get("location")).toBe(
      "http://localhost:3000/?auth_error=missing_auth_code",
    );

    const unconfigured = await GET(
      new NextRequest("http://localhost:3000/auth/callback?code=abc"),
    );
    expect(unconfigured.headers.get("location")).toBe(
      "http://localhost:3000/?auth_error=supabase_not_configured",
    );
  });

  it("exchanges a valid auth code and redirects to a safe local path", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });
    mocks.getConfig.mockReturnValue({
      status: "ready",
      url: "https://example.supabase.co",
      publishableKey: "test-key",
    });
    mocks.createServerClient.mockResolvedValue({
      auth: { exchangeCodeForSession },
    });

    const response = await GET(
      new NextRequest(
        `http://localhost:3000/auth/callback?code=valid-code&next=${encodeURIComponent("/safe-path?tab=briefs")}`,
      ),
    );
    expect(exchangeCodeForSession).toHaveBeenCalledWith("valid-code");
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/safe-path?tab=briefs",
    );
  });
});
