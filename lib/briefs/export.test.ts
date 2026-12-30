import { describe, expect, it } from "vitest";
import {
  buildExportFilename,
  createEditableBrief,
  formatBriefAsPlainText,
  sortQuestionsByPriority,
} from "./export";
import type { AnalysisResult } from "../analysis/types";

const sampleSource =
  "Build a modern website by March 31, 2027. Client name omitted.";

const sampleAnalysis: AnalysisResult = {
  findings: [
    {
      category: "Deliverable",
      content: "website",
      status: "confirmed",
      citations: [
        {
          quote: "website",
          start: sampleSource.indexOf("website"),
          end: sampleSource.indexOf("website") + "website".length,
        },
      ],
    },
    {
      category: "Needs clarification",
      content: "modern",
      status: "unclear",
      citations: [
        {
          quote: "modern",
          start: sampleSource.indexOf("modern"),
          end: sampleSource.indexOf("modern") + "modern".length,
        },
      ],
    },
    {
      category: "Target audience",
      content: "No target audience is specified.",
      status: "missing",
      citations: [],
    },
  ],
  questions: [
    { text: "Should we support dark mode?", priority: 3 },
    { text: "Which pages are required?", priority: 1 },
    { text: "Who is the primary audience?", priority: 2 },
  ],
};

describe("editable brief export helpers", () => {
  it("converts analysis results while preserving exact citations and sorting questions", () => {
    const editable = createEditableBrief(sampleAnalysis);

    expect(editable.findings[0].citations).toEqual(sampleAnalysis.findings[0].citations);
    expect(editable.findings[0].citations).not.toBe(sampleAnalysis.findings[0].citations);
    expect(editable.questions.map((question) => question.priority)).toEqual([1, 2, 3]);
    expect(sortQuestionsByPriority(sampleAnalysis.questions).map((q) => q.priority)).toEqual([
      1, 2, 3,
    ]);
  });

  it("exports plain text preserving citations, edits, unresolved fields, and priority order", () => {
    const editable = createEditableBrief(sampleAnalysis);
    editable.findings[0] = {
      ...editable.findings[0],
      content: "marketing website",
      edited: true,
    };
    editable.findings.push({
      id: "finding-added",
      category: "Budget",
      content: "Budget range not shared.",
      status: "missing",
      citations: [],
      added: true,
    });
    // Ensure a Missing item never exports a stale citation even if toggled from Confirmed.
    editable.findings[2] = {
      ...editable.findings[2],
      citations: [{ quote: "March 31, 2027", start: 26, end: 40 }],
    };

    const output = formatBriefAsPlainText({
      title: "Portfolio Site",
      sourceText: sampleSource,
      disclosure: "Deterministic analysis · no hosted AI provider was used.",
      findings: editable.findings,
      questions: editable.questions,
    });

    expect(output).toContain("BRIEFREADY — Portfolio Site");
    expect(output).toContain("Review status: Edited by reviewer before export.");
    expect(output).toContain("CONFIRMED DETAILS (1)");
    expect(output).toContain("- [Deliverable] marketing website (edited)");
    expect(output).toContain(
      `Source [${sampleSource.indexOf("website")}-${sampleSource.indexOf("website") + "website".length}]: "website"`,
    );
    expect(output).toContain("UNCLEAR DETAILS (1)");
    expect(output).toContain("MISSING / UNRESOLVED FIELDS (2)");
    expect(output).toContain("- [Target audience] No target audience is specified.");
    expect(output).toContain("- [Budget] Budget range not shared. (added)");
    expect(output).not.toContain('Source [26-40]: "March 31, 2027"');
    expect(output.indexOf("[P1 · High priority (P1)]")).toBeLessThan(
      output.indexOf("[P2 · Medium priority (P2)]"),
    );
    expect(output.indexOf("[P2 · Medium priority (P2)]")).toBeLessThan(
      output.indexOf("[P3 · Low priority (P3)]"),
    );
    expect(output).toContain("ORIGINAL REQUEST");
    expect(output).toContain(sampleSource);
  });

  it("notes uncited reviewer-added confirmed items clearly", () => {
    const output = formatBriefAsPlainText({
      sourceText: "Build a site.",
      disclosure: "Deterministic analysis · no hosted AI provider was used.",
      findings: [
        {
          id: "f-custom",
          category: "Scope",
          content: "Agreed during call.",
          status: "confirmed",
          citations: [],
          added: true,
        },
      ],
      questions: [],
    });

    expect(output).toContain("Source: None (reviewer-added or uncited)");
    expect(output).toContain("PRIORITIZED CLIENT QUESTIONS (0)");
  });

  it("builds safe export filenames from brief titles", () => {
    expect(buildExportFilename("Portfolio Site (2027)!")).toBe(
      "briefready-portfolio-site-2027.txt",
    );
    expect(buildExportFilename("   ")).toBe("briefready-brief.txt");
    expect(buildExportFilename("a".repeat(80)).length).toBeLessThanOrEqual(
      "briefready-".length + 48 + ".txt".length,
    );
  });
});
