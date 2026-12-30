import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());

vi.mock("./admin", () => ({
  createSupabaseAdminClient: () => ({ rpc }),
}));

import {
  recordHostedAIUsage,
  reserveHostedAIRequest,
} from "./hosted-quota";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
  rpc.mockResolvedValue({ data: true, error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Hosted AI quota accounting", () => {
  it("reserves against shared per-client and project limits using a keyed address hash", async () => {
    const request = new Request("https://briefready.example/api/hosted-analyze", {
      headers: { "x-forwarded-for": "203.0.113.9, 198.51.100.7" },
    });

    await expect(reserveHostedAIRequest(request)).resolves.toBe("allowed");

    expect(rpc).toHaveBeenCalledWith("reserve_hosted_ai_request", {
      p_client_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      p_client_daily_limit: 10,
      p_global_daily_limit: 500,
    });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain("198.51.100.7");
  });

  it("treats exhausted quota as limited and missing admin configuration as unavailable", async () => {
    const request = new Request("https://briefready.example/api/hosted-analyze");
    rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(reserveHostedAIRequest(request)).resolves.toBe("limited");

    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    await expect(reserveHostedAIRequest(request)).resolves.toBe("unavailable");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("records aggregate token counts without a source-text field", async () => {
    const request = new Request("https://briefready.example/api/hosted-analyze", {
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    await recordHostedAIUsage(request, 123, 45);

    expect(rpc).toHaveBeenCalledWith("record_hosted_ai_usage", {
      p_client_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      p_input_tokens: 123,
      p_output_tokens: 45,
    });
  });
});
