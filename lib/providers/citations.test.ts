import { describe, expect, it } from "vitest";
import { remapProviderCitations } from "./citations";
import { validateAnalysisOutput } from "../analysis/validation";

describe("remapProviderCitations", () => {
  it("maps citations in unchanged text back to original source offsets", () => {
    const source = "Contact Jane Smith. Build a website.";
    const providerText = "Contact [REDACTED_PERSON]. Build a website.";
    const citationStart = providerText.indexOf("website");
    const originalStart = source.indexOf("website");
    const mapped = remapProviderCitations(
      {
        findings: [
          {
            category: "Deliverable",
            content: "website",
            status: "confirmed",
            citations: [
              {
                quote: "website",
                start: citationStart,
                end: citationStart + "website".length,
              },
            ],
          },
        ],
        questions: [],
      },
      providerText,
      [
        {
          transformedStart: 0,
          transformedEnd: 8,
          sourceStart: 0,
          sourceEnd: 8,
        },
        {
          transformedStart: 8 + "[REDACTED_PERSON]".length,
          transformedEnd: providerText.length,
          sourceStart: 18,
          sourceEnd: source.length,
        },
      ],
    );

    const checked = validateAnalysisOutput(mapped, source);
    expect(checked.valid).toBe(true);
    if (!checked.valid) return;
    expect(checked.value.findings[0].citations).toEqual([
      {
        quote: "website",
        start: originalStart,
        end: originalStart + "website".length,
      },
    ]);
  });

  it("invalidates citations that touch a redaction placeholder", () => {
    const providerText = "Contact [REDACTED_PERSON].";
    const mapped = remapProviderCitations(
      {
        findings: [
          {
            category: "Contact",
            content: "Jane Smith",
            status: "confirmed",
            citations: [
              {
                quote: "[REDACTED_PERSON]",
                start: 8,
                end: providerText.length - 1,
              },
            ],
          },
        ],
        questions: [],
      },
      providerText,
      [
        {
          transformedStart: 0,
          transformedEnd: 8,
          sourceStart: 0,
          sourceEnd: 8,
        },
      ],
    );
    const checked = validateAnalysisOutput(mapped, "Contact Jane Smith.");

    expect(checked.valid).toBe(true);
    if (!checked.valid) return;
    expect(checked.value.findings[0].status).toBe("unclear");
    expect(checked.value.findings[0].citations).toEqual([]);
  });
});
