import { NextResponse } from "next/server";
import type { AuthContext } from "./auth-context";

export function privateJson(
  body: unknown,
  init?: ResponseInit,
): NextResponse {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function authFailureResponse(context: Exclude<AuthContext, { status: "authenticated" }>) {
  if (context.status === "unconfigured") {
    return privateJson(
      { error: "Saving is unavailable until Supabase is configured." },
      { status: 503 },
    );
  }
  if (context.status === "misconfigured") {
    return privateJson({ error: context.message }, { status: 503 });
  }
  if (context.status === "verification-error") {
    console.error("supabase_session_verification_failed", {
      code: context.code,
    });
    return privateJson(
      { error: "Could not verify your sign-in. Please try again." },
      { status: 503 },
    );
  }

  return privateJson({ error: "Sign in to access saved briefs." }, { status: 401 });
}

export function databaseFailureResponse(operation: string, code: string | null) {
  console.error("supabase_brief_operation_failed", { operation, code });
  return privateJson(
    { error: "The saved brief could not be processed. Please try again." },
    { status: 500 },
  );
}
