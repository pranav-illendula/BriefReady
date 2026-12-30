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
    const pending = createPendingSave(
      { id: validId, sourceText: "Build a site", title: "Build a site" },
      now,
    );

    expect(parsePendingSave(JSON.stringify(pending), now)).toEqual({
      status: "valid",
      value: pending,
    });
    expect(
      parsePendingSave(
        JSON.stringify({ ...pending, expiresAt: now + PENDING_SAVE_TTL_MS }),
        now + PENDING_SAVE_TTL_MS,
      ),
    ).toEqual({ status: "expired" });
    expect(parsePendingSave("{", now)).toEqual({ status: "invalid" });
  });
});
