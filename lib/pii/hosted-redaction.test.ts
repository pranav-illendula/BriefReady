import { describe, expect, it } from "vitest";
import { redactHostedText } from "./hosted-redaction";

describe("hosted-mode PII redaction", () => {
  it("redacts pattern-matched contact details and named entities", () => {
    const source =
      "Contact Jane Smith at jane.smith@example.com or 555-203-4567, 123 Main Street.";

    const result = redactHostedText(source);

    expect(result.status).toBe("redacted");
    if (result.status !== "redacted") return;
    expect(result.text).not.toContain("Jane Smith");
    expect(result.text).not.toContain("jane.smith@example.com");
    expect(result.text).not.toContain("555-203-4567");
    expect(result.text).not.toContain("123 Main Street");
    expect(result.disclosure).toBe("best-effort");
  });

  it("requires additional consent instead of returning unredacted text on scanner failure", () => {
    const result = redactHostedText("Contact Jane Smith.", {
      recognizeEntities() {
        throw new Error("recognizer unavailable");
      },
    });

    expect(result).toEqual({
      status: "scanner-unavailable",
      requiresAdditionalConsent: true,
    });
    expect(result).not.toHaveProperty("text");
  });
});
