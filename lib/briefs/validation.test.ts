import { describe, expect, it } from "vitest";
import {
  MAX_SOURCE_TEXT_LENGTH,
  validateCreateBriefInput,
} from "./validation";
import {
  createPendingSave,
  parsePendingSave,
  PENDING_SAVE_TTL_MS,
} from "./pending-save";

const validId = "d6f4ec78-2db3-4c50-9bb6-82442752f62a";

describe("brief save validation", () => {
  it("preserves source text while deriving a bounded default title", () => {
    const result = validateCreateBriefInput({
      id: validId,
      sourceText: "  Build a site\nInclude a contact page.  ",
    });

    expect(result).toEqual({
      valid: true,
      value: {
        id: validId,
        sourceText: "  Build a site\nInclude a contact page.  ",
        title: "Build a site",
      },
    });
  });

  it("rejects empty requests, oversized text, and invalid ids", () => {
    expect(validateCreateBriefInput({ id: validId, sourceText: "  " }).valid).toBe(false);
    expect(
      validateCreateBriefInput({
        id: validId,
        sourceText: "x".repeat(MAX_SOURCE_TEXT_LENGTH + 1),
      }).valid,
    ).toBe(false);
    expect(
      validateCreateBriefInput({ id: "not-a-uuid", sourceText: "Build a site" }).valid,
    ).toBe(false);
  });

  it("expires and rejects malformed OAuth pending saves", () => {
    const now = 1_000;
    const analysis = {
      findings: [
        {
          category: "Deliverable",
          content: "site",
          status: "confirmed" as const,
          citations: [{ quote: "site", start: 8, end: 12 }],
        },
      ],
      questions: [{ text: "Which pages?", priority: 1 as const }],
    };
    const pending = createPendingSave(
      { id: validId, sourceText: "Build a site", title: "Build a site", analysis },
      now,
    );

    expect(parsePendingSave(JSON.stringify(pending), now)).toEqual({
      status: "valid",
      value: pending,
    });
    expect(
      parsePendingSave(
        JSON.stringify({
          ...pending,
          analysis: {
            ...analysis,
            findings: [
              {
                category: "Deliverable",
                content: "site",
                status: "confirmed",
                citations: [{ quote: "wrong", start: 8, end: 13 }],
              },
            ],
          },
        }),
        now,
      ),
    ).toEqual({ status: "invalid" });
    expect(
      parsePendingSave(
        JSON.stringify({ ...pending, expiresAt: now + PENDING_SAVE_TTL_MS }),
        now + PENDING_SAVE_TTL_MS,
      ),
    ).toEqual({ status: "expired" });
    expect(parsePendingSave("{", now)).toEqual({ status: "invalid" });
  });

  it("validates optional analysis payload and strips citations from Missing items", () => {
    const result = validateCreateBriefInput({
      id: validId,
      sourceText: "Build a site.",
      title: "Site",
      analysis: {
        findings: [
          {
            category: "Deliverable",
            content: "Reviewed site scope",
            status: "confirmed",
            citations: [{ quote: "site", start: 8, end: 12 }],
          },
          {
            category: "Deadline",
            content: "No deadline provided.",
            status: "missing",
            citations: [{ quote: "site", start: 8, end: 12 }],
          },
        ],
        questions: [{ text: "When is launch?", priority: 1 }],
      },
    });

    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.value.analysis?.findings[0].content).toBe("Reviewed site scope");
    expect(result.value.analysis?.findings[1].citations).toEqual([]);
  });
});
