import {
  authFailureResponse,
  databaseFailureResponse,
  privateJson,
} from "../../../../lib/supabase/api-response";
import { getAuthContext } from "../../../../lib/supabase/auth-context";
import { isSameOriginRequest } from "../../../../lib/supabase/request-security";
import { isBriefId } from "../../../../lib/briefs/validation";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!isBriefId(id)) {
    return privateJson({ error: "Saved brief not found." }, { status: 404 });
  }

  const auth = await getAuthContext();
  if (auth.status !== "authenticated") {
    return authFailureResponse(auth);
  }

  const { data, error } = await auth.supabase
    .from("briefs")
    .select("id, title, source_text, created_at, updated_at")
    .eq("id", id)
    .eq("user_id", auth.userId)
    .maybeSingle();

  if (error) {
    return databaseFailureResponse("get_brief", error.code);
  }
  if (!data) {
    return privateJson({ error: "Saved brief not found." }, { status: 404 });
  }

  return privateJson({ brief: data });
}

export async function DELETE(request: Request, context: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return privateJson({ error: "Cross-origin delete requests are not allowed." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!isBriefId(id)) {
    return privateJson({ error: "Saved brief not found." }, { status: 404 });
  }

  const auth = await getAuthContext();
  if (auth.status !== "authenticated") {
    return authFailureResponse(auth);
  }

  const { data, error } = await auth.supabase
    .from("briefs")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.userId)
    .select("id");

  if (error) {
    return databaseFailureResponse("delete_brief", error.code);
  }
  if (!data.length) {
    return privateJson({ error: "Saved brief not found." }, { status: 404 });
  }

  return privateJson({ deleted: true });
}
