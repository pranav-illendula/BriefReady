import { createSupabaseAdminClient } from "../../../lib/supabase/admin";
import { authFailureResponse, privateJson } from "../../../lib/supabase/api-response";
import { getAuthContext } from "../../../lib/supabase/auth-context";
import { isSameOriginRequest } from "../../../lib/supabase/request-security";

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return privateJson({ error: "Cross-origin account deletion is not allowed." }, { status: 403 });
  }

  const auth = await getAuthContext();
  if (auth.status !== "authenticated") {
    return authFailureResponse(auth);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return privateJson(
      { error: "Account deletion is unavailable until the server admin key is configured." },
      { status: 503 },
    );
  }

  const { error } = await admin.auth.admin.deleteUser(auth.userId);
  if (error) {
    console.error("supabase_account_deletion_failed", { code: error.code });
    return privateJson(
      { error: "Your account could not be deleted. Please try again." },
      { status: 500 },
    );
  }

  const { error: signOutError } = await auth.supabase.auth.signOut({ scope: "local" });
  if (signOutError) {
    console.error("supabase_deleted_account_session_cleanup_failed", {
      code: signOutError.code,
    });
  }

  return privateJson({
    deleted: true,
    sessionCleared: !signOutError,
  });
}
