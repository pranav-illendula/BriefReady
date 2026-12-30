import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "../../../lib/supabase/config";
import { createSupabaseServerClient } from "../../../lib/supabase/server";

function safeReturnPath(value: string | null): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return "/";
  }
  let parsed: URL;
  try {
    parsed = new URL(value, "https://briefready.invalid");
  } catch {
    return "/";
  }
  if (parsed.origin !== "https://briefready.invalid") return "/";
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export async function GET(request: NextRequest) {
  const config = getSupabaseConfig();
  const returnPath = safeReturnPath(request.nextUrl.searchParams.get("next"));
  const callbackError = request.nextUrl.searchParams.get("error");

  if (callbackError) {
    const url = new URL(returnPath, request.url);
    url.searchParams.set("auth_error", "google_sign_in_cancelled");
    return NextResponse.redirect(url);
  }

  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    const url = new URL(returnPath, request.url);
    url.searchParams.set("auth_error", "missing_auth_code");
    return NextResponse.redirect(url);
  }

  if (config.status !== "ready") {
    const url = new URL(returnPath, request.url);
    url.searchParams.set("auth_error", "supabase_not_configured");
    return NextResponse.redirect(url);
  }

  const supabase = await createSupabaseServerClient(config);
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    const url = new URL(returnPath, request.url);
    url.searchParams.set("auth_error", "session_exchange_failed");
    return NextResponse.redirect(url);
  }

  return NextResponse.redirect(new URL(returnPath, request.url));
}
