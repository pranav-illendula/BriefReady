import {
  authFailureResponse,
  databaseFailureResponse,
  privateJson,
} from "../../../../lib/supabase/api-response";
import { getAuthContext } from "../../../../lib/supabase/auth-context";
import { isSameOriginRequest } from "../../../../lib/supabase/request-security";
import { isBriefId } from "../../../../lib/briefs/validation";
import type { AnalysisQuestion, AnalysisResult, SourceCitation } from "../../../../lib/analysis/types";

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

  const [findingsResult, citationsResult, questionsResult] = await Promise.all([
    auth.supabase
      .from("brief_findings")
      .select("id, category, content, status, created_at")
      .eq("brief_id", id)
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: true }),
    auth.supabase
      .from("brief_citations")
      .select("finding_id, source_quote, source_start, source_end, created_at")
      .eq("brief_id", id)
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: true }),
    auth.supabase
      .from("brief_questions")
      .select("question, priority, sort_order")
      .eq("brief_id", id)
      .eq("user_id", auth.userId)
      .order("sort_order", { ascending: true }),
  ]);

  if (findingsResult.error) {
    return databaseFailureResponse("get_brief_findings", findingsResult.error.code);
  }
  if (citationsResult.error) {
    return databaseFailureResponse("get_brief_citations", citationsResult.error.code);
  }
  if (questionsResult.error) {
    return databaseFailureResponse("get_brief_questions", questionsResult.error.code);
  }

  const citationsByFinding = new Map<string, SourceCitation[]>();
  for (const row of citationsResult.data) {
    const existing = citationsByFinding.get(row.finding_id) ?? [];
    existing.push({
      quote: row.source_quote,
      start: row.source_start,
      end: row.source_end,
    });
    citationsByFinding.set(row.finding_id, existing);
  }

  const findings = findingsResult.data.map((row) => ({
    category: row.category,
    content: row.content,
    status: row.status,
    citations: row.status === "missing" ? [] : (citationsByFinding.get(row.id) ?? []),
  }));

  const questions: AnalysisQuestion[] = questionsResult.data.map((row) => ({
    text: row.question,
    priority: (row.priority === 1 || row.priority === 2 || row.priority === 3
      ? row.priority
      : 2) as AnalysisQuestion["priority"],
  }));

  const analysis: AnalysisResult | null =
    findings.length > 0 || questions.length > 0 ? { findings, questions } : null;

  return privateJson({ brief: data, analysis });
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
