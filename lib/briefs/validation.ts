export const MAX_SOURCE_TEXT_LENGTH = 100_000;
export const MAX_BRIEF_TITLE_LENGTH = 120;

export type CreateBriefInput = {
  id: string;
  sourceText: string;
  title: string;
};

export type CreateBriefInputResult =
  | { valid: true; value: CreateBriefInput }
  | { valid: false; message: string };

export function validateCreateBriefInput(value: unknown): CreateBriefInputResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { valid: false, message: "Provide a brief object." };
  }

  const input = value as Record<string, unknown>;
  const id = typeof input.id === "string" ? input.id : "";
  if (!isBriefId(id)) {
    return { valid: false, message: "The brief identifier is invalid." };
  }
  if (typeof input.sourceText !== "string" || !input.sourceText.trim()) {
    return { valid: false, message: "The original request cannot be empty." };
  }
  if (input.sourceText.length > MAX_SOURCE_TEXT_LENGTH) {
    return {
      valid: false,
      message: `Requests must be ${MAX_SOURCE_TEXT_LENGTH.toLocaleString()} characters or fewer.`,
    };
  }

  const firstLine = input.sourceText.split(/\r?\n/, 1)[0]?.trim();
  const title = typeof input.title === "string" ? input.title.trim() : firstLine;
  const normalizedTitle = title || "Untitled brief";
  if (normalizedTitle.length > MAX_BRIEF_TITLE_LENGTH) {
    return {
      valid: false,
      message: `Brief titles must be ${MAX_BRIEF_TITLE_LENGTH} characters or fewer.`,
    };
  }

  return {
    valid: true,
    value: { id, sourceText: input.sourceText, title: normalizedTitle },
  };
}

export function isBriefId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
