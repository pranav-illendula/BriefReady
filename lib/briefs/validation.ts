import {
  FINDING_STATUSES,
  type AnalysisFinding,
  type AnalysisQuestion,
  type AnalysisResult,
  type FindingStatus,
  type SourceCitation,
} from "../analysis/types";

export const MAX_SOURCE_TEXT_LENGTH = 100_000;
export const MAX_BRIEF_TITLE_LENGTH = 120;
const MAX_SAVED_FINDINGS = 100;
const MAX_SAVED_QUESTIONS = 20;
const MAX_SAVED_CITATIONS_PER_FINDING = 5;
const MAX_CATEGORY_LENGTH = 80;
const MAX_FINDING_CONTENT_LENGTH = 500;
const MAX_CITATION_LENGTH = 2_000;
const MAX_QUESTION_LENGTH = 500;

export type CreateBriefInput = {
  id: string;
  sourceText: string;
  title: string;
  analysis?: AnalysisResult;
};

export type CreateBriefInputResult =
  | { valid: true; value: CreateBriefInput }
  | { valid: false; message: string };

export type ValidatedBriefAnalysisResult =
  | { valid: true; value: AnalysisResult }
  | { valid: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

export function validateBriefAnalysis(
  value: unknown,
  sourceText: string,
): ValidatedBriefAnalysisResult {
  if (!isRecord(value) || !hasOnlyKeys(value, ["findings", "questions"])) {
    return { valid: false, message: "Saved analysis must contain only findings and questions." };
  }
  if (
    !Array.isArray(value.findings) ||
    value.findings.length > MAX_SAVED_FINDINGS ||
    !Array.isArray(value.questions) ||
    value.questions.length > MAX_SAVED_QUESTIONS
  ) {
    return { valid: false, message: "Saved analysis contains an invalid number of items." };
  }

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
      rawFinding.citations.length > MAX_SAVED_CITATIONS_PER_FINDING
    ) {
      return { valid: false, message: "Saved analysis contains a malformed finding." };
    }

    const status = rawFinding.status as FindingStatus;
    const citations: SourceCitation[] = [];
    if (status !== "missing") {
      for (const rawCitation of rawFinding.citations) {
        if (
          !isRecord(rawCitation) ||
          !hasOnlyKeys(rawCitation, ["quote", "start", "end"]) ||
          typeof rawCitation.quote !== "string" ||
          rawCitation.quote.length === 0 ||
          rawCitation.quote.length > MAX_CITATION_LENGTH ||
          typeof rawCitation.start !== "number" ||
          typeof rawCitation.end !== "number" ||
          !Number.isInteger(rawCitation.start) ||
          !Number.isInteger(rawCitation.end) ||
          rawCitation.start < 0 ||
          rawCitation.end <= rawCitation.start ||
          rawCitation.end > sourceText.length ||
          sourceText.slice(rawCitation.start, rawCitation.end) !== rawCitation.quote
        ) {
          return { valid: false, message: "Saved analysis contains an invalid citation." };
        }
        citations.push({
          quote: rawCitation.quote,
          start: rawCitation.start,
          end: rawCitation.end,
        });
      }
    }

    findings.push({
      category: rawFinding.category.trim(),
      content: rawFinding.content.trim(),
      status,
      citations,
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
      return { valid: false, message: "Saved analysis contains a malformed question." };
    }
    questions.push({
      text: rawQuestion.text.trim(),
      priority: rawQuestion.priority as 1 | 2 | 3,
    });
  }

  return { valid: true, value: { findings, questions } };
}

export function validateCreateBriefInput(value: unknown): CreateBriefInputResult {
  if (!isRecord(value)) {
    return { valid: false, message: "Provide a brief object." };
  }

  const id = typeof value.id === "string" ? value.id : "";
  if (!isBriefId(id)) {
    return { valid: false, message: "The brief identifier is invalid." };
  }
  if (typeof value.sourceText !== "string" || !value.sourceText.trim()) {
    return { valid: false, message: "The original request cannot be empty." };
  }
  if (value.sourceText.length > MAX_SOURCE_TEXT_LENGTH) {
    return {
      valid: false,
      message: `Requests must be ${MAX_SOURCE_TEXT_LENGTH.toLocaleString()} characters or fewer.`,
    };
  }

  const firstLine = value.sourceText.split(/\r?\n/, 1)[0]?.trim();
  const title = typeof value.title === "string" ? value.title.trim() : firstLine;
  const normalizedTitle = title || "Untitled brief";
  if (normalizedTitle.length > MAX_BRIEF_TITLE_LENGTH) {
    return {
      valid: false,
      message: `Brief titles must be ${MAX_BRIEF_TITLE_LENGTH} characters or fewer.`,
    };
  }

  let analysis: AnalysisResult | undefined;
  if (value.analysis !== undefined && value.analysis !== null) {
    const checked = validateBriefAnalysis(value.analysis, value.sourceText);
    if (!checked.valid) {
      return { valid: false, message: checked.message };
    }
    analysis = checked.value;
  }

  return {
    valid: true,
    value: {
      id,
      sourceText: value.sourceText,
      title: normalizedTitle,
      ...(analysis ? { analysis } : {}),
    },
  };
}

export function isBriefId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
