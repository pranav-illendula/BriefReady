import { isBriefId } from "./validation";

export const PENDING_SAVE_KEY = "briefready:pending-save";
export const PENDING_SAVE_TTL_MS = 10 * 60 * 1000;

export type PendingSave = {
  id: string;
  sourceText: string;
  title: string;
  expiresAt: number;
};

export type PendingSaveResult =
  | { status: "valid"; value: PendingSave }
  | { status: "expired" }
  | { status: "invalid" };

export function createPendingSave(
  value: Omit<PendingSave, "expiresAt">,
  now = Date.now(),
): PendingSave {
  return { ...value, expiresAt: now + PENDING_SAVE_TTL_MS };
}

export function parsePendingSave(
  raw: string,
  now = Date.now(),
): PendingSaveResult {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { status: "invalid" };
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { status: "invalid" };
  }

  const pending = value as Record<string, unknown>;
  if (
    typeof pending.id !== "string" ||
    !isBriefId(pending.id) ||
    typeof pending.sourceText !== "string" ||
    !pending.sourceText.trim() ||
    typeof pending.title !== "string" ||
    !pending.title.trim() ||
    typeof pending.expiresAt !== "number" ||
    !Number.isFinite(pending.expiresAt)
  ) {
    return { status: "invalid" };
  }

  if (pending.expiresAt <= now) {
    return { status: "expired" };
  }

  return {
    status: "valid",
    value: {
      id: pending.id,
      sourceText: pending.sourceText,
      title: pending.title,
      expiresAt: pending.expiresAt,
    },
  };
}
