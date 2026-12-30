import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  authFailureResponse,
  databaseFailureResponse,
  privateJson,
} from "../../../lib/supabase/api-response";
import { getAuthContext } from "../../../lib/supabase/auth-context";
import { isSameOriginRequest } from "../../../lib/supabase/request-security";
import { readJsonBody } from "../../../lib/analysis/request-body";
import {
  MAX_SOURCE_TEXT_LENGTH,
  validateCreateBriefInput,
} from "../../../lib/briefs/validation";

const MAX_BRIEF_REQUEST_BYTES = MAX_SOURCE_TEXT_LENGTH * 6 + 128_000;

export async function GET() {
  const auth = await getAuthContext();
  if (auth.status !== "authenticated") {
    return authFailureResponse(auth);
  }

  const { data, error } = await auth.supabase
    .from("briefs")
    .select("id, title, created_at, updated_at")
    .eq("user_id", auth.userId)
    .order("updated_at", { ascending: false })
    .limit(50);

  if (error) {
    return databaseFailureResponse("list_briefs", error.code);
  }

  return privateJson({ briefs: data });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return privateJson({ error: "Cross-origin save requests are not allowed." }, { status: 403 });
  }

  const auth = await getAuthContext();
  if (auth.status !== "authenticated") {
    return authFailureResponse(auth);
  }

  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_BRIEF_REQUEST_BYTES);
  } catch (error) {
    if (error instanceof RangeError && error.message === "request_too_large") {
      return privateJson(
        { error: "The brief payload is too large to save." },
        { status: 413 },
      );
    }
    return privateJson({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const input = validateCreateBriefInput(body);
  if (!input.valid) {
    return privateJson({ error: input.message }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from("briefs")
    .upsert({
      id: input.value.id,
      user_id: auth.userId,
      source_text: input.value.sourceText,
      title: input.value.title,
    }, { onConflict: "id", ignoreDuplicates: true })
    .select("id, title, created_at, updated_at")
    .maybeSingle();

  if (error) {
    return databaseFailureResponse("create_brief", error.code);
  }

  if (data && input.value.analysis) {
    const rollbackBrief = async () => {
      await auth.supabase
        .from("briefs")
        .delete()
        .eq("id", input.value.id)
        .eq("user_id", auth.userId);
    };

    const findingRows = input.value.analysis.findings.map((finding) => ({
      id: randomUUID(),
      brief_id: input.value.id,
      user_id: auth.userId,
      category: finding.category,
      content: finding.content,
      status: finding.status,
    }));

    const citationRows = input.value.analysis.findings.flatMap((finding, index) =>
      finding.status === "missing"
        ? []
        : finding.citations.map((citation) => ({
            id: randomUUID(),
            finding_id: findingRows[index].id,
            brief_id: input.value.id,
            user_id: auth.userId,
            source_quote: citation.quote,
            source_start: citation.start,
            source_end: citation.end,
          })),
    );

    const questionRows = input.value.analysis.questions.map((question, index) => ({
      id: randomUUID(),
      brief_id: input.value.id,
      user_id: auth.userId,
      question: question.text,
      priority: question.priority,
      sort_order: index,
    }));

    if (findingRows.length) {
      const { error: findingsError } = await auth.supabase
        .from("brief_findings")
        .insert(findingRows);
      if (findingsError) {
        await rollbackBrief();
        return databaseFailureResponse("create_brief_findings", findingsError.code);
      }
    }

    if (citationRows.length) {
      const { error: citationsError } = await auth.supabase
        .from("brief_citations")
        .insert(citationRows);
      if (citationsError) {
        await rollbackBrief();
        return databaseFailureResponse("create_brief_citations", citationsError.code);
      }
    }

    if (questionRows.length) {
      const { error: questionsError } = await auth.supabase
        .from("brief_questions")
        .insert(questionRows);
      if (questionsError) {
        await rollbackBrief();
        return databaseFailureResponse("create_brief_questions", questionsError.code);
      }
    }
  }

  let savedBrief = data;
  if (!savedBrief) {
    const { data: existing, error: lookupError } = await auth.supabase
      .from("briefs")
      .select("id, title, created_at, updated_at")
      .eq("id", input.value.id)
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (lookupError) {
      return databaseFailureResponse("confirm_brief_save", lookupError.code);
    }
    savedBrief = existing;
  }

  if (!savedBrief) {
    return privateJson(
      { error: "The saved brief could not be confirmed. Please try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ brief: savedBrief }, {
    status: data ? 201 : 200,
    headers: { "Cache-Control": "private, no-store" },
  });
}
