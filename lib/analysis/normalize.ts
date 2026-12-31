import type { AnalysisFinding, SourceCitation } from "./types";

export type CommitmentStrength = "confirmed" | "unclear";

// Approximate numerical wording ("approximately ₹12–15 lakh", "roughly $20k")
// still conveys an explicitly provided estimate/range for budgets.
const APPROXIMATE_PATTERN =
  /\b(?:approx(?:imately|\.)?|around|about|roughly|est(?:imated|\.)?|ballpark)\b|~/i;

// Genuine uncertainty or non-commitment (not yet decided/approved).
const GENUINE_UNCERTAINTY_PATTERN =
  /\b(?:maybe|perhaps|tentative(?:ly)?|possibly|probably|tbd|to\s+be\s+(?:determined|decided|confirmed)|not\s+(?:yet\s+)?final(?:ized)?|not\s+sure|undecided|uncertain|unclear|pending\s+approval|subject\s+to\s+change|if\s+possible|could\s+(?:also\s+)?(?:use|be|include)|might\s+(?:need|use|be)|no\s+idea|unknown)\b/i;

// Soft preferences / optionality (used for features/NFRs/timelines, not explicit tech names).
const PREFERENCE_OR_OPTIONAL_PATTERN =
  /\b(?:hopefully|ideally|prefer(?:ably|red)?|would\s+prefer|nice\s+to\s+have|optional(?:ly)?|considering|exploring|evaluating|flexible|open\s+to(?:\s+(?:suggestions?|alternatives?|recommendations?))?)\b/i;

// Explicitly signals openness to alternative choices (kept as its own separate unclear note).
export const OPEN_TO_ALTERNATIVES_PATTERN =
  /\b(?:open\s+to\s+(?:alternatives?|recommendations?|suggestions?|other\s+(?:options?|tools?|stacks?|technologies?))|alternatives?\s+(?:are\s+)?(?:welcome|acceptable|fine|okay)|flexible\s+on\s+(?:the\s+)?(?:stack|tech(?:nology)?|tools?)|can\s+recommend\s+(?:alternatives?|a\s+stack)|not\s+(?:strictly\s+)?tied\s+to)\b/i;

const MANDATORY_PATTERN =
  /\b(?:must|required|mandatory|approved|confirmed|fixed|strictly|committed|will\s+use|shall)\b/i;

function getLocalClauses(text: string, matchStart: number, matchLength: number) {
  const before = text.slice(Math.max(0, matchStart - 55), matchStart);
  const inside = text.slice(matchStart, matchStart + matchLength);
  const after = text.slice(
    matchStart + matchLength,
    Math.min(text.length, matchStart + matchLength + 60),
  );
  const clauseBefore = before.split(/[;,.]/).pop() ?? before;
  const clauseAfter = after.split(/[;,.]/)[0] ?? after;
  return { before, inside, after, clauseBefore, clauseAfter };
}

/**
 * Classifies general statements (timelines, features, NFRs, deployment, etc.)
 * as firm requirements ("confirmed") or tentative/optional/preferred ("unclear").
 */
export function detectCommitmentStrength(
  text: string,
  matchStart: number,
  matchLength: number,
): CommitmentStrength {
  const { inside, after, clauseBefore, clauseAfter } = getLocalClauses(
    text,
    matchStart,
    matchLength,
  );

  if (
    GENUINE_UNCERTAINTY_PATTERN.test(inside) ||
    PREFERENCE_OR_OPTIONAL_PATTERN.test(inside) ||
    APPROXIMATE_PATTERN.test(inside)
  ) {
    return "unclear";
  }

  if (
    GENUINE_UNCERTAINTY_PATTERN.test(clauseBefore) ||
    PREFERENCE_OR_OPTIONAL_PATTERN.test(clauseBefore) ||
    APPROXIMATE_PATTERN.test(clauseBefore)
  ) {
    return "unclear";
  }

  if (
    GENUINE_UNCERTAINTY_PATTERN.test(clauseAfter) ||
    PREFERENCE_OR_OPTIONAL_PATTERN.test(clauseAfter) ||
    APPROXIMATE_PATTERN.test(clauseAfter)
  ) {
    return "unclear";
  }

  if (
    /\b(?:approx(?:imately|\.)?|roughly|tentative(?:ly)?|estimated|ballpark|maybe|tbd|optional|nice\s+to\s+have|if\s+possible|undecided|not\s+decided|open\s+to)\b/i.test(
      after,
    ) &&
    !MANDATORY_PATTERN.test(clauseBefore)
  ) {
    return "unclear";
  }

  return "confirmed";
}

/**
 * Budget-specific commitment classifier:
 * An explicitly stated approximate budget or range (e.g. "approximately ₹12–15 lakh",
 * "roughly $20,000", "estimated Rs. 10 lakh") is CONFIRMED provided information.
 * Only genuine uncertainty ("TBD", "maybe", "not sure", "flexible", "pending approval")
 * or missing currency (when ambiguous) classifies it as UNCLEAR.
 */
export function detectBudgetCommitment(
  text: string,
  matchStart: number,
  matchLength: number,
  hasCurrency: boolean,
): CommitmentStrength {
  if (!hasCurrency) return "unclear";

  const { inside, clauseBefore, clauseAfter } = getLocalClauses(
    text,
    matchStart,
    matchLength,
  );

  if (
    GENUINE_UNCERTAINTY_PATTERN.test(inside) ||
    GENUINE_UNCERTAINTY_PATTERN.test(clauseBefore) ||
    GENUINE_UNCERTAINTY_PATTERN.test(clauseAfter)
  ) {
    return "unclear";
  }

  if (
    /\b(?:flexible|open\s+to|negotiable)\b/i.test(clauseBefore) ||
    /\b(?:flexible|negotiable)\b/i.test(clauseAfter)
  ) {
    return "unclear";
  }

  return "confirmed";
}

/**
 * Technology-preference commitment classifier:
 * An explicitly named technology preference (e.g. "prefer Next.js", "Next.js preferred")
 * is CONFIRMED as a stated preference even if the client is also open to alternatives.
 * Only genuine doubt about that specific choice ("maybe Next.js", "TBD", "not sure")
 * marks the technology itself as UNCLEAR.
 */
export function detectTechCommitment(
  text: string,
  matchStart: number,
  matchLength: number,
): CommitmentStrength {
  const { inside, clauseBefore, clauseAfter } = getLocalClauses(
    text,
    matchStart,
    matchLength,
  );

  if (
    GENUINE_UNCERTAINTY_PATTERN.test(inside) ||
    GENUINE_UNCERTAINTY_PATTERN.test(clauseBefore) ||
    GENUINE_UNCERTAINTY_PATTERN.test(clauseAfter)
  ) {
    return "unclear";
  }

  // Optional/nice-to-have choices remain unclear; explicit preferences stay confirmed.
  if (
    /\b(?:nice\s+to\s+have|optional(?:ly)?|could\s+use|might\s+use)\b/i.test(clauseBefore) ||
    /\b(?:nice\s+to\s+have|optional(?:ly)?)\b/i.test(clauseAfter)
  ) {
    return "unclear";
  }

  return "confirmed";
}

function singularizeToken(token: string): string {
  if (token.length <= 3) return token;
  if (/(?:ss|us|is|os)$/.test(token)) return token;
  if (token.endsWith("ies") && token.length > 4) return `${token.slice(0, -3)}y`;
  if (/(?:ches|shes|xes|zes|ses)$/.test(token) && token.length > 4) {
    return token.slice(0, -2);
  }
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

/**
 * Produces a canonical key for semantic deduplication across formatting,
 * casing, punctuation, hyphenation, and simple plural variants.
 */
export function canonicalizeRequirement(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[-–—_/]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(singularizeToken)
    .join(" ");
}

/**
 * Splits a natural-language list ("A, B, and C", "A; B; C") while respecting
 * parentheticals so inner commas do not break an item apart.
 */
export function splitClauseList(raw: string): { item: string; localStart: number }[] {
  const results: { item: string; localStart: number }[] = [];
  let depth = 0;
  let segmentStart = 0;

  const pushSlice = (endIdx: number) => {
    const slice = raw.slice(segmentStart, endIdx);
    const parts = slice.split(/\s+(?:and|&)\s+/i);
    let cursor = segmentStart;
    for (const part of parts) {
      const partIdx = raw.indexOf(part, cursor);
      if (partIdx < 0) continue;
      const trimmed = part.replace(/^[,\s;]+|[,\s;.]+$/g, "").trim();
      if (trimmed) {
        const leading = part.indexOf(trimmed);
        results.push({ item: trimmed, localStart: partIdx + Math.max(0, leading) });
      }
      cursor = partIdx + part.length;
    }
  };

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if ((ch === "," || ch === ";") && depth === 0) {
      pushSlice(i);
      segmentStart = i + 1;
    }
  }
  pushSlice(raw.length);
  return results;
}

export function mergeCitations(
  existing: SourceCitation[],
  incoming: SourceCitation[],
  maxCount = 5,
): SourceCitation[] {
  const seen = new Set<string>();
  const merged: SourceCitation[] = [];
  for (const citation of [...existing, ...incoming]) {
    const key = `${citation.start}:${citation.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(citation);
    if (merged.length >= maxCount) break;
  }
  return merged;
}

function isTokenSubset(shorter: string, longer: string): boolean {
  const shortTokens = shorter.split(" ").filter(Boolean);
  const longTokens = new Set(longer.split(" ").filter(Boolean));
  if (shortTokens.length === 0 || shortTokens.length >= longTokens.size) return false;
  return shortTokens.every((token) => longTokens.has(token));
}

/**
 * Deduplicates exact, plural/formatting-variant, and subsumed findings within
 * the same category and status while retaining source citations (up to 5).
 * Also prevents the exact same Technology preference token from appearing in
 * both CONFIRMED and UNCLEAR (keeping CONFIRMED while preserving distinct
 * "open to alternatives" notes).
 */
export function deduplicateFindings(findings: AnalysisFinding[]): AnalysisFinding[] {
  const result: AnalysisFinding[] = [];
  const keyToIndex = new Map<string, number>();

  for (const finding of findings) {
    const catKey = finding.category.toLocaleLowerCase().trim();
    const contentKey = canonicalizeRequirement(finding.content);
    const exactKey = `${catKey}::${finding.status}::${contentKey}`;

    const existingIdx = keyToIndex.get(exactKey);
    if (existingIdx !== undefined) {
      const existing = result[existingIdx];
      existing.citations = mergeCitations(existing.citations, finding.citations);
      continue;
    }

    // For Technology preferences, never list the exact same technology under both
    // confirmed and unclear — prefer confirmed when explicitly stated.
    if (catKey === "technology preferences") {
      if (finding.status === "unclear") {
        const confirmedSame = result.find(
          (existing) =>
            existing.category.toLocaleLowerCase().trim() === catKey &&
            existing.status === "confirmed" &&
            canonicalizeRequirement(existing.content) === contentKey,
        );
        if (confirmedSame) {
          confirmedSame.citations = mergeCitations(confirmedSame.citations, finding.citations);
          continue;
        }
      } else if (finding.status === "confirmed") {
        const unclearSameIdx = result.findIndex(
          (existing) =>
            existing.category.toLocaleLowerCase().trim() === catKey &&
            existing.status === "unclear" &&
            canonicalizeRequirement(existing.content) === contentKey,
        );
        if (unclearSameIdx >= 0) {
          result[unclearSameIdx] = {
            ...finding,
            citations: mergeCitations(finding.citations, result[unclearSameIdx].citations),
          };
          keyToIndex.set(exactKey, unclearSameIdx);
          continue;
        }
      }
    }

    // For confirmed/unclear scope-like findings, suppress a single generic lowercase token
    // when a more specific phrase in the same category already contains it
    // (e.g. "booking" when "appointment booking" is already present), while preserving
    // distinct capitalized page names ("Contact" vs "contact form") and distinct multi-word
    // capabilities ("seller management" vs "seller inventory management").
    const isSingleLowercase =
      /^[a-z]/.test(finding.content) && !finding.content.includes(" ");
    if (
      finding.status !== "missing" &&
      (catKey === "pages and features" || catKey === "deliverables" || catKey === "integrations")
    ) {
      const subsumedBy = result.findIndex(
        (existing) =>
          isSingleLowercase &&
          existing.category.toLocaleLowerCase().trim() === catKey &&
          existing.status === finding.status &&
          isTokenSubset(contentKey, canonicalizeRequirement(existing.content)),
      );
      if (subsumedBy >= 0) {
        result[subsumedBy].citations = mergeCitations(
          result[subsumedBy].citations,
          finding.citations,
        );
        continue;
      }

      const subsumesIdx = result.findIndex((existing) => {
        const existingIsSingleLower =
          /^[a-z]/.test(existing.content) && !existing.content.includes(" ");
        return (
          existingIsSingleLower &&
          existing.category.toLocaleLowerCase().trim() === catKey &&
          existing.status === finding.status &&
          isTokenSubset(canonicalizeRequirement(existing.content), contentKey)
        );
      });
      if (subsumesIdx >= 0) {
        const merged = mergeCitations(finding.citations, result[subsumesIdx].citations);
        const supportsNew =
          finding.status !== "confirmed" ||
          merged.some((c) =>
            c.quote.toLocaleLowerCase().includes(finding.content.toLocaleLowerCase()),
          );
        if (supportsNew) {
          result[subsumesIdx] = {
            ...finding,
            citations: merged,
          };
          keyToIndex.set(exactKey, subsumesIdx);
          continue;
        }
      }
    }

    keyToIndex.set(exactKey, result.length);
    result.push({
      ...finding,
      citations: finding.status === "missing" ? [] : mergeCitations([], finding.citations),
    });
  }

  return result;
}
