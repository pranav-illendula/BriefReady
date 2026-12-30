import "server-only";

import { createHmac } from "node:crypto";
import { createSupabaseAdminClient } from "./admin";

const GLOBAL_DAILY_LIMIT = 500;
const CLIENT_DAILY_LIMIT = 10;

function getClientHash(request: Request): string | null {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey) return null;
  const forwardedFor = request.headers.get("x-forwarded-for");
  const clientAddress = forwardedFor
    ?.split(",")
    .map((address) => address.trim())
    .filter(Boolean)
    .at(-1) || "unknown";
  return createHmac("sha256", serviceRoleKey).update(clientAddress).digest("hex");
}

export async function reserveHostedAIRequest(
  request: Request,
): Promise<"allowed" | "limited" | "unavailable"> {
  const clientHash = getClientHash(request);
  const admin = createSupabaseAdminClient();
  if (!clientHash || !admin) return "unavailable";

  try {
    const { data, error } = await admin.rpc("reserve_hosted_ai_request", {
      p_client_hash: clientHash,
      p_client_daily_limit: CLIENT_DAILY_LIMIT,
      p_global_daily_limit: GLOBAL_DAILY_LIMIT,
    });
    if (error) {
      console.error("hosted_ai_quota_reservation_failed", { code: error.code });
      return "unavailable";
    }
    return data ? "allowed" : "limited";
  } catch {
    console.error("hosted_ai_quota_reservation_failed");
    return "unavailable";
  }
}

export async function recordHostedAIUsage(
  request: Request,
  inputTokens: number,
  outputTokens: number,
): Promise<void> {
  const clientHash = getClientHash(request);
  const admin = createSupabaseAdminClient();
  if (!clientHash || !admin) {
    console.error("hosted_ai_usage_recording_unavailable");
    return;
  }

  try {
    const { error } = await admin.rpc("record_hosted_ai_usage", {
      p_client_hash: clientHash,
      p_input_tokens: inputTokens,
      p_output_tokens: outputTokens,
    });
    if (error) {
      console.error("hosted_ai_usage_recording_failed", { code: error.code });
    }
  } catch {
    console.error("hosted_ai_usage_recording_failed");
  }
}
