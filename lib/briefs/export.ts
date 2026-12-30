import type {
  AnalysisQuestion,
  AnalysisResult,
  FindingStatus,
  SourceCitation,
} from "../analysis/types";

export type EditableFinding = {
  id: string;
  category: string;
  content: string;
  status: FindingStatus;
  citations: SourceCitation[];
  edited?: boolean;
  added?: boolean;
};

export type EditableQuestion = {
  id: string;
  text: string;
  priority: AnalysisQuestion["priority"];
  edited?: boolean;
  added?: boolean;
};

export type EditableBrief = {
  findings: EditableFinding[];
  questions: EditableQuestion[];
};

export type ExportBriefInput = {
  title?: string;
  sourceText: string;
  disclosure: string;
  findings: EditableFinding[];
  questions: EditableQuestion[];
};

const PRIORITY_LABELS: Record<AnalysisQuestion["priority"], string> = {
  1: "High priority (P1)",
  2: "Medium priority (P2)",
  3: "Low priority (P3)",
};

export function sortQuestionsByPriority<T extends { priority: AnalysisQuestion["priority"] }>(
  questions: T[],
): T[] {
  return [...questions].sort((left, right) => left.priority - right.priority);
}

export function createEditableBrief(result: AnalysisResult): EditableBrief {
  return {
    findings: result.findings.map((finding, index) => ({
      id: `finding-${index}`,
      category: finding.category,
      content: finding.content,
      status: finding.status,
      citations: finding.citations.map((citation) => ({ ...citation })),
    })),
    questions: sortQuestionsByPriority(
      result.questions.map((question, index) => ({
        id: `question-${index}`,
        text: question.text,
        priority: question.priority,
      })),
    ),
  };
}

export function deriveBriefTitle(sourceText: string, override?: string): string {
  const candidate = (override ?? "").trim() || sourceText.split(/\r?\n/, 1)[0]?.trim() || "";
  return candidate.slice(0, 120) || "Untitled brief";
}

export function buildExportFilename(title?: string): string {
  const slug = (title ?? "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug ? `briefready-${slug}.txt` : "briefready-brief.txt";
}

function formatFindingLine(finding: EditableFinding): string[] {
  const tags: string[] = [];
  if (finding.added) tags.push("added");
  else if (finding.edited) tags.push("edited");
  const suffix = tags.length ? ` (${tags.join(", ")})` : "";
  const lines = [`- [${finding.category}] ${finding.content}${suffix}`];

  if (finding.status !== "missing" && finding.citations.length > 0) {
    for (const citation of finding.citations) {
      lines.push(
        `  Source [${citation.start}-${citation.end}]: "${citation.quote}"`,
      );
    }
  } else if (finding.status === "confirmed") {
    lines.push("  Source: None (reviewer-added or uncited)");
  }

  return lines;
}

export function formatBriefAsPlainText(input: ExportBriefInput): string {
  const title = deriveBriefTitle(input.sourceText, input.title);
  const confirmed = input.findings.filter((finding) => finding.status === "confirmed");
  const unclear = input.findings.filter((finding) => finding.status === "unclear");
  const missing = input.findings.filter((finding) => finding.status === "missing");
  const questions = sortQuestionsByPriority(input.questions);
  const hasEdits =
    input.findings.some((finding) => finding.edited || finding.added) ||
    input.questions.some((question) => question.edited || question.added);

  const lines: string[] = [
    `BRIEFREADY — ${title}`,
    "=".repeat(Math.min(72, Math.max(24, `BRIEFREADY — ${title}`.length))),
    `Analysis note: ${input.disclosure}`,
  ];
  if (hasEdits) {
    lines.push("Review status: Edited by reviewer before export.");
  }

  lines.push("", `CONFIRMED DETAILS (${confirmed.length})`);
  if (confirmed.length) {
    for (const finding of confirmed) {
      lines.push(...formatFindingLine(finding));
    }
  } else {
    lines.push("- None");
  }

  lines.push("", `UNCLEAR DETAILS (${unclear.length})`);
  if (unclear.length) {
    for (const finding of unclear) {
      lines.push(...formatFindingLine(finding));
    }
  } else {
    lines.push("- None");
  }

  lines.push("", `MISSING / UNRESOLVED FIELDS (${missing.length})`);
  if (missing.length) {
    for (const finding of missing) {
      lines.push(...formatFindingLine(finding));
    }
  } else {
    lines.push("- None");
  }

  lines.push("", `PRIORITIZED CLIENT QUESTIONS (${questions.length})`);
  if (questions.length) {
    questions.forEach((question, index) => {
      const tags: string[] = [];
      if (question.added) tags.push("added");
      else if (question.edited) tags.push("edited");
      const suffix = tags.length ? ` (${tags.join(", ")})` : "";
      lines.push(
        `${index + 1}. [P${question.priority} · ${PRIORITY_LABELS[question.priority]}] ${question.text}${suffix}`,
      );
    });
  } else {
    lines.push("- None");
  }

  lines.push("", "ORIGINAL REQUEST", "----------------", input.sourceText);

  return `${lines.join("\n")}\n`;
}
