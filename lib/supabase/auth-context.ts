import { createSupabaseServerClient } from "./server";
import { getSupabaseConfig } from "./config";

export type AuthContext =
  | { status: "unconfigured" }
  | { status: "misconfigured"; message: string }
  | { status: "anonymous" }
  | { status: "verification-error"; code: string | null }
  | {
      status: "authenticated";
      supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
      userId: string;
    };

export async function getAuthContext(): Promise<AuthContext> {
  const config = getSupabaseConfig();
  if (config.status === "missing") {
    return { status: "unconfigured" };
  }
  if (config.status === "invalid") {
    return { status: "misconfigured", message: config.message };
  }

  const supabase = await createSupabaseServerClient(config);
  const { data, error } = await supabase.auth.getClaims();

  if (error) {
    if (error.name === "AuthSessionMissingError") {
      return { status: "anonymous" };
    }
    return { status: "verification-error", code: error.code ?? null };
  }

  const userId = data?.claims?.sub;
  if (typeof userId !== "string") {
    return { status: "anonymous" };
  }

  return { status: "authenticated", supabase, userId };
}
