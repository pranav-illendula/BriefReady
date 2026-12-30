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
  it("blocks external, protocol-relative, and backslash open redirects", async () => {
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example"]) {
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
      new NextRequest("http://localhost:3000/auth/callback?code=valid-code&next=%2F"),
    );
    expect(exchangeCodeForSession).toHaveBeenCalledWith("valid-code");
    expect(response.headers.get("location")).toBe("http://localhost:3000/");
  });
});
