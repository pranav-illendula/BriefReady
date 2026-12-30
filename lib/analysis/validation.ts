import {
  FINDING_STATUSES,
  type AnalysisFinding,
  type AnalysisQuestion,
  type AnalysisResult,
  type FindingStatus,
  type SourceCitation,
} from "./types";

export const MAX_ANALYSIS_SOURCE_LENGTH = 100_000;
const MAX_FINDINGS = 100;
const MAX_QUESTIONS = 20;
const MAX_CATEGORY_LENGTH = 80;
const MAX_FINDING_CONTENT_LENGTH = 500;
const MAX_CITATION_LENGTH = 2_000;
const MAX_QUESTION_LENGTH = 500;

export type AnalysisInputResult =
  | { valid: true; sourceText: string }
  | { valid: false; message: string };

export type AnalysisOutputResult =
  | { valid: true; value: AnalysisResult; warnings: string[] }
  | { valid: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

export function validateAnalysisInput(value: unknown): AnalysisInputResult {
  if (!isRecord(value) || !hasOnlyKeys(value, ["sourceText"])) {
    return { valid: false, message: "Provide an object with only sourceText." };
  }
  if (typeof value.sourceText !== "string" || !value.sourceText.trim()) {
    return { valid: false, message: "Paste a project request before starting a review." };
  }
  if (value.sourceText.length > MAX_ANALYSIS_SOURCE_LENGTH) {
    return {
      valid: false,
      message: `Requests must be ${MAX_ANALYSIS_SOURCE_LENGTH.toLocaleString()} characters or fewer.`,
    };
  }
  return { valid: true, sourceText: value.sourceText };
}

function hasValidCitationShape(value: unknown): value is SourceCitation {
  if (!isRecord(value) || !hasOnlyKeys(value, ["quote", "start", "end"])) return false;
  return (
    typeof value.quote === "string" &&
    value.quote.length > 0 &&
    value.quote.length <= MAX_CITATION_LENGTH &&
    Number.isInteger(value.start) &&
    Number.isInteger(value.end)
  );
}

function isLiteralClaimSupported(
  content: string,
  citations: SourceCitation[],
): boolean {
  const claim = content.trim().toLocaleLowerCase();
  return citations.some((citation) =>
    citation.quote.toLocaleLowerCase().includes(claim),
  );
}

export function validateAnalysisOutput(
  value: unknown,
  sourceText: string,
): AnalysisOutputResult {
  if (!isRecord(value) || !hasOnlyKeys(value, ["findings", "questions"])) {
    return { valid: false, message: "Analysis output must contain only findings and questions." };
  }
  if (
    !Array.isArray(value.findings) ||
    value.findings.length > MAX_FINDINGS ||
    !Array.isArray(value.questions) ||
    value.questions.length > MAX_QUESTIONS
  ) {
    return { valid: false, message: "Analysis output contains an invalid number of items." };
  }

  const warnings: string[] = [];
  const findings: AnalysisFinding[] = [];
  for (const rawFinding of value.findings) {
    if (
      !isRecord(rawFinding) ||
      !hasOnlyKeys(rawFinding, ["category", "content", "status", "citations"]) ||
      typeof rawFinding.category !== "string" ||
      !rawFinding.category.trim() ||
      rawFinding.category.length > MAX_CATEGORY_LENGTH ||
      typeof rawFinding.content !== "string" ||
      !rawFinding.content.trim() ||
      rawFinding.content.length > MAX_FINDING_CONTENT_LENGTH ||
      !FINDING_STATUSES.includes(rawFinding.status as FindingStatus) ||
      !Array.isArray(rawFinding.citations) ||
      rawFinding.citations.length > 5 ||
      !rawFinding.citations.every(hasValidCitationShape)
    ) {
      return { valid: false, message: "Analysis output contains a malformed finding." };
    }

    const citations = rawFinding.citations as SourceCitation[];
    const verifiedCitations = citations.filter(
      (citation) =>
        citation.start >= 0 &&
        citation.end > citation.start &&
        citation.end <= sourceText.length &&
        sourceText.slice(citation.start, citation.end) === citation.quote,
    );
    const hasInvalidCitation = verifiedCitations.length !== citations.length;
    let status = rawFinding.status as FindingStatus;
    let content = rawFinding.content.trim();
    let finalCitations = verifiedCitations;

    if (status === "missing") {
      if (citations.length) warnings.push("Removed source citations from a Missing finding.");
      finalCitations = [];
    } else if (
      hasInvalidCitation ||
      finalCitations.length === 0 ||
      (status === "confirmed" && !isLiteralClaimSupported(content, finalCitations))
    ) {
      status = "unclear";
      content = "This detail needs verification against the original request.";
      warnings.push("Downgraded an unsupported or invalidly cited finding to Unclear.");
    }

    findings.push({
      category: rawFinding.category.trim(),
      content,
      status,
      citations: finalCitations,
    });
  }

  const questions: AnalysisQuestion[] = [];
  for (const rawQuestion of value.questions) {
    if (
      !isRecord(rawQuestion) ||
      !hasOnlyKeys(rawQuestion, ["text", "priority"]) ||
      typeof rawQuestion.text !== "string" ||
      !rawQuestion.text.trim() ||
      rawQuestion.text.length > MAX_QUESTION_LENGTH ||
      typeof rawQuestion.priority !== "number" ||
      !Number.isInteger(rawQuestion.priority) ||
      rawQuestion.priority < 1 ||
      rawQuestion.priority > 3
    ) {
      return { valid: false, message: "Analysis output contains a malformed question." };
    }
    questions.push({
      text: rawQuestion.text.trim(),
      priority: rawQuestion.priority as 1 | 2 | 3,
    });
  }

  return { valid: true, value: { findings, questions }, warnings };
}
