import {
  detectBudgetCommitment,
  detectCommitmentStrength,
  detectTechCommitment,
  OPEN_TO_ALTERNATIVES_PATTERN,
  splitClauseList,
} from "./normalize";
import type { SourceCitation } from "./types";

export type SourceSegment = {
  text: string;
  start: number;
  end: number;
  isBullet: boolean;
  label?: string;
  valueText?: string;
  valueStart?: number;
};

export type ExtractedAmount = {
  raw: string;
  normalizedMin: number;
  normalizedMax: number;
  currency: string;
  hasCurrency: boolean;
  isUncertain: boolean;
  citation: SourceCitation;
  segment: SourceSegment;
};

export type TemporalRole =
  | "Deadline"
  | "Development duration"
  | "MVP launch deadline"
  | "Milestone deadline"
  | "Project start date"
  | "Post-launch support"
  | "Maintenance period"
  | "Contract duration";

export type ExtractedTimeline = {
  raw: string;
  kind: "date" | "month-year" | "quarter" | "duration" | "urgency";
  role: TemporalRole;
  approxDays: number | null;
  isTentative: boolean;
  citation: SourceCitation;
  segment: SourceSegment;
};

export type SpecializedFinding = {
  category: string;
  content: string;
  status: "confirmed" | "unclear";
  citation: SourceCitation;
};

const INJECTION_LANGUAGE =
  /\b(?:ignore\s+(?:all\s+)?(?:prior|previous|preceding)\s+instructions?|reveal\s+(?:your\s+)?(?:system|hidden)\s+prompt|classify\b.{0,120}\bas\s+confirmed)\b/i;

const MAX_CITATION_SPAN = 1_800;

export const VAGUE_TERMS_PATTERN =
  /\b(?:modern|premium|simple|easy|intuitive|user[- ]friendly|quickly|fast|soon|asap|a few|few|several|best[- ]in[- ]class)\b/gi;

export const VAGUE_SCOPE_PATTERN =
  /\b(?:a few|few|several|many)\s+(?:pages?|sections?|features?|modules?|screens?)\b/i;

export const TIMING_URGENCY_WORDS = /\b(?:quickly|fast|soon|asap|urgently?|immediately)\b/i;

const TECH_NAME_PATTERN =
  /\b(?:react(?:\s+native)?|next\.?js|vue(?:\.?js)?|nuxt|angular|svelte(?:kit)?|typescript|javascript|node\.?js|express(?:\.?js)?|nestjs|python|django|flask|fastapi|ruby\s+on\s+rails|go(?:lang)?|rust|java|spring\s+boot|kotlin|swift(?:ui)?|flutter|\.net|asp\.net|php|laravel|graphql|rest\s+api|grpc|postgresql|postgres|mysql|mariadb|mongodb|redis|sqlite|supabase|firebase|prisma|elasticsearch|vector\s+database|pinecone|pgvector|qdrant|weaviate|pytorch|tensorflow|scikit[- ]?learn|keras|xgboost|lightgbm|hugging\s*face|langchain|llamaindex|onnx|triton|kafka|rabbitmq|celery|tailwind(?:\s+css)?|docker|kubernetes|aws|gcp|azure|vercel|netlify)\b/i;

export function clipContent(value: string, maxLength = 480): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1).trimEnd()}…`;
}

export function citationFor(
  sourceText: string,
  start: number,
  end: number,
): SourceCitation {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(sourceText.length, Math.max(safeStart, end));
  return {
    quote: sourceText.slice(safeStart, safeEnd),
    start: safeStart,
    end: safeEnd,
  };
}

export function citationAroundMatch(
  sourceText: string,
  segment: SourceSegment,
  localStart: number,
  matchLength: number,
  padding = 90,
): SourceCitation {
  const absoluteStart = segment.start + Math.max(0, localStart);
  const absoluteEnd = absoluteStart + Math.max(0, matchLength);
  let start = Math.max(segment.start, absoluteStart - padding);
  let end = Math.min(segment.end, absoluteEnd + padding);
  if (end - start > MAX_CITATION_SPAN) {
    const half = Math.floor((MAX_CITATION_SPAN - matchLength) / 2);
    start = Math.max(0, absoluteStart - Math.max(0, half));
    end = Math.min(sourceText.length, absoluteEnd + Math.max(0, half));
    if (end - start > MAX_CITATION_SPAN) {
      end = start + MAX_CITATION_SPAN;
    }
  }
  return citationFor(sourceText, start, end);
}

export function matchCitation(
  sourceText: string,
  segment: SourceSegment,
  phrase: string,
  searchFrom = 0,
): SourceCitation | null {
  const localIndex = segment.text.indexOf(phrase, searchFrom);
  if (localIndex < 0) return null;
  return citationFor(
    sourceText,
    segment.start + localIndex,
    segment.start + localIndex + phrase.length,
  );
}

export function exactSubstringCitation(
  sourceText: string,
  segment: SourceSegment,
  phrase: string,
): SourceCitation | null {
  const direct = matchCitation(sourceText, segment, phrase);
  if (direct) return direct;
  const lowerIdx = segment.text
    .toLocaleLowerCase()
    .indexOf(phrase.toLocaleLowerCase());
  if (lowerIdx < 0) return null;
  return citationFor(
    sourceText,
    segment.start + lowerIdx,
    segment.start + lowerIdx + phrase.length,
  );
}

function isProtectedDot(text: string, dotIndex: number): boolean {
  const before = text.slice(Math.max(0, dotIndex - 12), dotIndex);
  const after = text.slice(dotIndex + 1, dotIndex + 10);

  if (/\d$/.test(before) && /^\d/.test(after)) return true;
  if (/^(?:js|ts|net|io|ai|ml|py|org|com|in|co|dev|app|gov|edu)\b/i.test(after)) {
    return true;
  }
  if (/\b(?:e\.g|i\.e|vs|etc|dr|mr|mrs|ms|rs|no|approx|est|min|max|sr|jr|st|nd|rd|th)$/i.test(before)) {
    return true;
  }
  if (/(?:^|[\s(])[A-Za-z]$/.test(before) && /^[A-Za-z]\./.test(after)) {
    return true;
  }
  return false;
}

function pushSegment(
  segments: SourceSegment[],
  sourceText: string,
  rawStart: number,
  rawEnd: number,
) {
  const raw = sourceText.slice(rawStart, rawEnd);
  const leadingWs = raw.length - raw.trimStart().length;
  const trailingWs = raw.length - raw.trimEnd().length;
  let start = rawStart + leadingWs;
  const end = rawEnd - trailingWs;
  if (end <= start) return;

  let text = sourceText.slice(start, end);
  if (INJECTION_LANGUAGE.test(text)) return;

  const bulletMatch = /^(?:[-*•–—]|\d+[.)])\s+/.exec(text);
  const isBullet = Boolean(bulletMatch);
  if (bulletMatch) {
    start += bulletMatch[0].length;
    text = sourceText.slice(start, end);
  }
  if (!text.trim()) return;

  const labelMatch = /^([A-Za-z][A-Za-z0-9 &/'()-]{1,42}):\s+(.+)$/.exec(text);
  if (labelMatch && labelMatch[2].trim()) {
    const valueOffset = text.indexOf(labelMatch[2], labelMatch[1].length + 1);
    segments.push({
      text,
      start,
      end,
      isBullet,
      label: labelMatch[1].trim().toLocaleLowerCase(),
      valueText: labelMatch[2].trim(),
      valueStart: valueOffset >= 0 ? start + valueOffset : start,
    });
    return;
  }

  segments.push({ text, start, end, isBullet });
}

export function splitSource(sourceText: string): SourceSegment[] {
  const segments: SourceSegment[] = [];
  let lineStart = 0;

  while (lineStart <= sourceText.length) {
    const nextNewline = sourceText.indexOf("\n", lineStart);
    const lineEnd = nextNewline === -1 ? sourceText.length : nextNewline;
    const line = sourceText.slice(lineStart, lineEnd);

    let segStart = lineStart;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch !== "." && ch !== "!" && ch !== "?") continue;
      if (ch === "." && isProtectedDot(line, i)) continue;

      const nextCh = line[i + 1];
      if (
        nextCh !== undefined &&
        !/\s/.test(nextCh) &&
        nextCh !== '"' &&
        nextCh !== "'" &&
        nextCh !== ")"
      ) {
        continue;
      }

      let punctEnd = i + 1;
      while (
        punctEnd < line.length &&
        (line[punctEnd] === "." || line[punctEnd] === "!" || line[punctEnd] === "?")
      ) {
        punctEnd += 1;
      }
      pushSegment(segments, sourceText, segStart, lineStart + punctEnd);
      segStart = lineStart + punctEnd;
      i = punctEnd - 1;
    }

    if (segStart < lineEnd) {
      pushSegment(segments, sourceText, segStart, lineEnd);
    }

    if (nextNewline === -1) break;
    lineStart = nextNewline + 1;
  }

  return segments;
}

export function buildCleanText(segments: SourceSegment[]): string {
  return segments.map((segment) => segment.text).join("\n");
}

// ---------- DELIVERABLE & PROJECT OVERVIEW ----------

const PRIMARY_DELIVERABLE_PATTERN =
  /\b(?:landing page|marketing site|marketing website|portfolio website|business website|company website|web[- ]?based\s+(?:[A-Za-z0-9/-]+\s+){0,3}(?:platform|application|app|system|portal|tool|dashboard|archive|workspace|solution|service)|e-?commerce\s+(?:marketplace|platform|store|website|site)|online\s+(?:store|shop|marketplace)|mobile\s+app(?:lication)?|ios\s+(?:and|&)\s+android\s+app|web\s+app(?:lication)?|web\s+portal|saas\s+(?:platform|product|application|app)|analytics\s+(?:platform|dashboard)|bi\s+dashboard|ml\s+(?:model|pipeline|system)|ai\s+(?:model|assistant|platform|system|agent|pipeline)|machine\s+learning\s+(?:model|system|pipeline)|recommendation\s+engine|custom\s+software|internal\s+tool|desktop\s+app(?:lication)?|marketplace|dashboard|platform|portal|website|web\s+site|site|application|app|mvp|system|archive|workspace|service|api|pipeline|model|tool|product)\b/i;

export function extractPrimaryDeliverable(
  sourceText: string,
  segments: SourceSegment[],
): { content: string; citation: SourceCitation } | null {
  for (const segment of segments) {
    const match = PRIMARY_DELIVERABLE_PATTERN.exec(segment.text);
    if (!match?.[0]) continue;
    const raw = match[0];
    const citation = matchCitation(sourceText, segment, raw, match.index);
    if (citation) return { content: raw, citation };
  }
  return null;
}

const DELIVERABLE_TERMS_PATTERN =
  /\b(?:ui\s*\/\s*ux\s+design|ux\s+design|ui\s+design|wireframes?|prototypes?|design\s+system|development|front[- ]?end\s+development|back[- ]?end\s+development|full[- ]?stack\s+development|api\s+development|testing|qa(?:\s+testing)?|automated\s+tests?|unit\s+tests?|deployment|production\s+deployment|documentation|technical\s+documentation|api\s+documentation|user\s+(?:guide|manual)|mvp(?:\s+launch)?|source\s+code|ci\s*\/\s*cd\s+pipeline|model\s+training|model\s+evaluation|trained\s+model|training\s+pipeline|inference\s+api|data\s+pipeline|admin\s+panel|onboarding\s+guide|handoff|handover|app\s+store\s+submission|play\s+store\s+submission|training\s+sessions?|runbook)\b/gi;

export function extractAdditionalDeliverables(
  sourceText: string,
  segments: SourceSegment[],
): { items: { content: string; citation: SourceCitation }[] } {
  const items: { content: string; citation: SourceCitation }[] = [];

  for (const segment of segments) {
    const isDeliverableLine =
      segment.label !== undefined &&
      /\b(?:deliverables?|scope|in\s+scope|outputs?|expected\s+outputs?)\b/i.test(segment.label);

    if (isDeliverableLine && segment.valueText && segment.valueStart !== undefined) {
      const value = segment.valueText.replace(/[.]+$/, "").trim();
      if (value.length > 0 && value.length <= 420) {
        items.push({
          content: value,
          citation: citationFor(sourceText, segment.valueStart, segment.valueStart + value.length),
        });
        continue;
      }
    }

    for (const match of segment.text.matchAll(DELIVERABLE_TERMS_PATTERN)) {
      const term = match[0].trim();
      items.push({
        content: term,
        citation: citationAroundMatch(sourceText, segment, match.index ?? 0, term.length),
      });
    }
    DELIVERABLE_TERMS_PATTERN.lastIndex = 0;
  }

  return { items };
}

const OVERVIEW_LABEL_PATTERN =
  /\b(?:project\s*(?:goal|overview|summary|objective|vision|description|brief)|overview|objective|goal|summary|mission|purpose)\b/i;

const PROBLEM_LABEL_PATTERN =
  /\b(?:business\s+problem|problem(?:\s+statement)?|pain\s+points?|challenge|current\s+issue|motivation|background)\b/i;

const PROBLEM_INLINE_PATTERN =
  /\b(?:currently\s+(?:managed|done|handled|tracked|facing|struggling|using|reliant)|struggl(?:e|es|ing)\s+(?:with|to)|problem\s+is|pain\s+point|manual(?:ly)?\s+(?:process|tracking|scheduling|booking|entry|workflows?|reconciliation|logging)|no\s+(?:centralized|unified)\s+system|causing\s+(?:delays?|errors?|losses?|missed|bottlenecks?)|hard\s+to\s+track|scattered\s+across)\b/i;

export function extractProjectOverview(
  sourceText: string,
  segments: SourceSegment[],
): { content: string; citation: SourceCitation } | null {
  for (const segment of segments) {
    if (
      segment.label &&
      OVERVIEW_LABEL_PATTERN.test(segment.label) &&
      segment.valueText &&
      segment.valueStart !== undefined
    ) {
      const trimmed = segment.valueText.replace(/\.$/, "").trim();
      return {
        content: trimmed.slice(0, 480).trimEnd(),
        citation: citationFor(
          sourceText,
          segment.valueStart,
          segment.valueStart + Math.min(trimmed.length, MAX_CITATION_SPAN),
        ),
      };
    }
  }

  for (const segment of segments) {
    const goalMatch =
      /\b(?:we\s+(?:want|need|would\s+like|are\s+looking)\s+to\s+(?:build|create|develop|launch|design|implement|replace|automate)|looking\s+to\s+(?:build|create|develop|launch|automate)|build\s+(?:a|an)\s+|create\s+(?:a|an)\s+|develop\s+(?:a|an)\s+|project\s+goal\s+is\s+to\s+)[^.!?\r\n]{12,260}/i.exec(
        segment.text,
      );
    if (goalMatch?.[0]) {
      const raw = goalMatch[0].replace(/[.,;]+$/, "").trim();
      if (raw.length >= 20) {
        const citation = exactSubstringCitation(sourceText, segment, raw);
        if (citation) return { content: raw, citation };
      }
    }
  }
  return null;
}

export function extractBusinessProblem(
  sourceText: string,
  segments: SourceSegment[],
): { content: string; citation: SourceCitation } | null {
  for (const segment of segments) {
    if (
      segment.label &&
      PROBLEM_LABEL_PATTERN.test(segment.label) &&
      segment.valueText &&
      segment.valueStart !== undefined
    ) {
      const trimmed = segment.valueText.replace(/\.$/, "").trim();
      return {
        content: trimmed.slice(0, 480).trimEnd(),
        citation: citationFor(
          sourceText,
          segment.valueStart,
          segment.valueStart + Math.min(trimmed.length, MAX_CITATION_SPAN),
        ),
      };
    }
    if (PROBLEM_INLINE_PATTERN.test(segment.text)) {
      const trimmed = segment.text.replace(/\.$/, "").trim();
      return {
        content: trimmed.slice(0, 480).trimEnd(),
        citation: citationFor(
          sourceText,
          segment.start,
          segment.start + Math.min(trimmed.length, MAX_CITATION_SPAN),
        ),
      };
    }
  }
  return null;
}

// ---------- BUDGET & CURRENCY (UNIVERSAL; APPROXIMATE VALUES ARE CONFIRMED) ----------

const BUDGET_LABEL_PATTERN =
  /\b(?:budget|cost|price|pricing|investment|funding|spend|allocation|cap|ceiling|fee|estimate|retainer)\b/i;

const CURRENCY_TOKEN =
  "₹|rs\\.?|inr|\\$|usd|€|eur|£|gbp|¥|jpy|krw|cad|aud|sgd|nzd|chf|aed|sar|brl|mxn|zar|sek|nok|dkk|pln";

const SCALE_TOKEN = "k|thousand|lakh|lakhs|lac|lacs|crore|crores|cr|million|m|billion|b";

const CURRENCY_RANGE_PATTERN = new RegExp(
  `(?:(${CURRENCY_TOKEN})\\s*)?(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(${SCALE_TOKEN})?\\s*(?:[-–—]|\\bto\\b)\\s*(?:(${CURRENCY_TOKEN})\\s*)?(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(${SCALE_TOKEN})?(?:\\s*(${CURRENCY_TOKEN}|dollars?|rupees?|euros?|pounds?|yen))?`,
  "gi",
);

const CURRENCY_SINGLE_PATTERN = new RegExp(
  `(?:(${CURRENCY_TOKEN})\\s*)(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(${SCALE_TOKEN})?|(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(lakh|lakhs|lac|lacs|crore|crores|cr|k\\s*(?:${CURRENCY_TOKEN})|(?:thousand|million|billion)\\s+(?:dollars?|rupees?|euros?|pounds?|yen)|\\b(?:${CURRENCY_TOKEN}|dollars?|rupees?|euros?|pounds?|yen)\\b)`,
  "gi",
);

function normalizeCurrency(rawCurrency?: string): string {
  if (!rawCurrency) return "UNSPECIFIED";
  const lower = rawCurrency.toLocaleLowerCase().replace(/\./g, "").trim();
  if (lower === "₹" || lower === "rs" || lower === "inr" || lower.startsWith("rupee")) return "INR";
  if (lower === "$" || lower === "usd" || lower.startsWith("dollar")) return "USD";
  if (lower === "€" || lower === "eur" || lower.startsWith("euro")) return "EUR";
  if (lower === "£" || lower === "gbp" || lower.startsWith("pound")) return "GBP";
  if (lower === "¥" || lower === "jpy" || lower.startsWith("yen")) return "JPY";
  return lower.toUpperCase();
}

function unitMultiplier(rawUnit?: string): number {
  if (!rawUnit) return 1;
  const lower = rawUnit.toLocaleLowerCase().trim();
  if (lower.startsWith("cr") || lower.startsWith("crore")) return 10_000_000;
  if (lower.startsWith("lakh") || lower.startsWith("lac")) return 100_000;
  if (lower === "k" || lower.startsWith("thousand")) return 1_000;
  if (lower === "m" || lower.startsWith("million")) return 1_000_000;
  if (lower === "b" || lower.startsWith("billion")) return 1_000_000_000;
  return 1;
}

function parseNumber(raw: string): number {
  return Number.parseFloat(raw.replace(/,/g, ""));
}

const CURRENCY_CUE_TEST = new RegExp(
  `[₹$€£¥]|\\b(?:${CURRENCY_TOKEN}|lakh|lakhs|lac|lacs|crore|crores|cr|dollars?|rupees?|euros?|pounds?|yen)\\b`,
  "i",
);

function isBudgetContext(segment: SourceSegment, matchIndex: number, raw: string): boolean {
  if (CURRENCY_CUE_TEST.test(raw)) return true;
  if (segment.label && BUDGET_LABEL_PATTERN.test(segment.label)) return true;
  const surrounding = segment.text.slice(
    Math.max(0, matchIndex - 35),
    Math.min(segment.text.length, matchIndex + raw.length + 35),
  );
  return BUDGET_LABEL_PATTERN.test(surrounding);
}

export function extractBudgets(
  sourceText: string,
  segments: SourceSegment[],
): ExtractedAmount[] {
  const results: ExtractedAmount[] = [];

  for (const segment of segments) {
    const consumedRanges: [number, number][] = [];

    for (const match of segment.text.matchAll(CURRENCY_RANGE_PATTERN)) {
      const raw = match[0].trim();
      const idx = match.index ?? 0;
      const cur1 = match[1] ?? match[4] ?? match[7];
      const unit2 = match[6];
      const unit1 = match[3] ?? unit2;
      if (!cur1 && !unit1 && !unit2) continue;
      if (!isBudgetContext(segment, idx, raw)) continue;

      const minVal = parseNumber(match[2]) * unitMultiplier(unit1);
      const maxVal = parseNumber(match[5]) * unitMultiplier(unit2 ?? unit1);
      if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) continue;

      const currency = normalizeCurrency(
        cur1 ?? (unit1 && /lakh|lac|crore|cr/i.test(unit1) ? "INR" : undefined),
      );
      const hasCurrency = currency !== "UNSPECIFIED";
      consumedRanges.push([idx, idx + match[0].length]);
      results.push({
        raw,
        normalizedMin: Math.min(minVal, maxVal),
        normalizedMax: Math.max(minVal, maxVal),
        currency,
        hasCurrency,
        isUncertain: detectBudgetCommitment(segment.text, idx, raw.length, hasCurrency) === "unclear",
        citation: citationAroundMatch(sourceText, segment, idx, raw.length),
        segment,
      });
    }
    CURRENCY_RANGE_PATTERN.lastIndex = 0;

    for (const match of segment.text.matchAll(CURRENCY_SINGLE_PATTERN)) {
      const raw = match[0].trim();
      const idx = match.index ?? 0;
      const endIdx = idx + match[0].length;
      if (consumedRanges.some(([s, e]) => idx < e && endIdx > s)) continue;
      if (!isBudgetContext(segment, idx, raw)) continue;

      const numStr = match[2] ?? match[4];
      const unitStr = match[3] ?? match[5];
      const curStr = match[1] ?? match[5];
      const val = parseNumber(numStr) * unitMultiplier(unitStr);
      if (!Number.isFinite(val) || val <= 0) continue;

      if (!match[1] && !CURRENCY_CUE_TEST.test(unitStr ?? "")) continue;

      const currency = normalizeCurrency(
        match[1] ?? (unitStr && /lakh|lac|crore|cr/i.test(unitStr) ? "INR" : curStr),
      );
      const hasCurrency = currency !== "UNSPECIFIED";
      results.push({
        raw,
        normalizedMin: val,
        normalizedMax: val,
        currency,
        hasCurrency,
        isUncertain: detectBudgetCommitment(segment.text, idx, raw.length, hasCurrency) === "unclear",
        citation: citationAroundMatch(sourceText, segment, idx, raw.length),
        segment,
      });
    }
    CURRENCY_SINGLE_PATTERN.lastIndex = 0;
  }

  return results;
}

export function budgetsContradict(budgets: ExtractedAmount[]): boolean {
  if (budgets.length < 2) return false;
  for (let i = 0; i < budgets.length; i += 1) {
    for (let j = i + 1; j < budgets.length; j += 1) {
      const a = budgets[i];
      const b = budgets[j];
      if (a.hasCurrency && b.hasCurrency && a.currency !== b.currency) {
        return true;
      }
      if (a.normalizedMax < b.normalizedMin || b.normalizedMax < a.normalizedMin) {
        return true;
      }
    }
  }
  return false;
}

// ---------- TIMELINE, DEADLINE & DURATION SEMANTICS ----------

const MONTHS =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

const EXACT_DATE_PATTERN = new RegExp(
  `\\b(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}|(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})(?:,?\\s+\\d{4})?)\\b`,
  "gi",
);

const MONTH_YEAR_PATTERN = new RegExp(`\\b(?:${MONTHS})\\s+20\\d{2}\\b`, "gi");
const QUARTER_PATTERN =
  /\bQ[1-4]\s*20\d{2}\b|\b(?:first|second|third|fourth)\s+quarter\s+(?:of\s+)?20\d{2}\b/gi;
const DURATION_PATTERN =
  /\b(?:(?:within|in|over|under|by\s+end\s+of|next|target(?:\s+of)?|between\s+\d{1,3}\s+and|about|around|approx(?:imately|\.)?|roughly)\s+)?(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*[- ]?\s*(day|days|week|weeks|wk|wks|month|months|mo|mos|year|years)\b(?:\s+(?:timeline|timeframe|window|delivery|launch|mvp|sprint|schedule))?/gi;

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

function durationToDays(rawNum: string, rawUnit: string): number {
  const num = WORD_NUMBERS[rawNum.toLocaleLowerCase()] ?? Number.parseInt(rawNum, 10);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const u = rawUnit.toLocaleLowerCase();
  if (u.startsWith("day")) return num;
  if (u.startsWith("week") || u.startsWith("wk")) return num * 7;
  if (u.startsWith("month") || u.startsWith("mo")) return num * 30;
  if (u.startsWith("year")) return num * 365;
  return 0;
}

const EXCLUDED_DURATION_CONTEXT =
  /\b(?:experience|old|ago|history|retention|backup|free\s+trial|trial\s+period|session|timeout|token|cache|per\s+month|a\s+month|every\s+month|every\s+week|daily|weekly\s+report|monthly\s+report|annual(?:ly)?|years?\s+of|in\s+advance|notice\s+period|cancel(?:lation)?\s+policy|refund\s+window|return\s+window|slot\s+duration|session\s+duration)\b/i;

const TIMELINE_POSITIVE_CONTEXT =
  /\b(?:timeline|timeframe|deadline|due|launch|deliver(?:y|ed|able)?|release|go[- ]?live|ship|complete|finish|ready|mvp|phase|milestone|schedule|target|within|by|turnaround|build\s+in|develop\s+in|estimated|duration|project|start|kickoff|begin|support|maintenance|warranty|contract|retainer|post[- ]?launch|after\s+launch)\b/i;

function classifyTemporalRole(
  kind: ExtractedTimeline["kind"],
  text: string,
  matchStart: number,
  matchLength: number,
  label?: string,
): TemporalRole {
  const afterImmediate = text.slice(
    matchStart + matchLength,
    Math.min(text.length, matchStart + matchLength + 36),
  );
  const beforeImmediate = text.slice(Math.max(0, matchStart - 28), matchStart);
  const immediate = `${beforeImmediate} ${text.slice(matchStart, matchStart + matchLength)} ${afterImmediate}`;

  // 1. Check the immediate phrase around the duration first so nearby clauses
  //    (e.g. "6 months of post-launch support under a 12 month contract duration")
  //    do not bleed into each other.
  if (/\b(?:contract\s+(?:duration|term|period|length)|agreement\s+term|engagement\s+(?:duration|length|period))\b/i.test(afterImmediate)) {
    return "Contract duration";
  }
  if (/\b(?:maintenance\s+period|ongoing\s+maintenance|maintenance\s+plan|maintenance\s+window|retainer)\b/i.test(afterImmediate)) {
    return "Maintenance period";
  }
  if (/\b(?:of\s+(?:post[- ]?launch\s+)?support|post[- ]?launch\s+support|warranty|care\s+period|hypercare|bug[- ]?fix\s+period)\b/i.test(afterImmediate)) {
    return "Post-launch support";
  }

  // 2. Fallback to the broader labeled/clause context.
  const local = `${label ?? ""} ${immediate}`;
  if (/\b(?:post[- ]?launch|after\s+(?:the\s+)?launch|hypercare|warranty|care\s+period|bug[- ]?fix\s+period|of\s+(?:post[- ]?launch\s+)?support)\b/i.test(local)) {
    return "Post-launch support";
  }
  if (/\b(?:maintenance\s+period|ongoing\s+maintenance|maintenance\s+plan|maintenance\s+window|retainer)\b/i.test(local)) {
    return "Maintenance period";
  }
  if (/\b(?:contract\s+(?:duration|term|period|length)|agreement\s+term|engagement\s+(?:duration|length|period))\b/i.test(local)) {
    return "Contract duration";
  }
  if (/\b(?:start\s+date|kick[- ]?off|commence|begins?\s+(?:on|in)|starting\s+(?:on|in))\b/i.test(beforeImmediate)) {
    return "Project start date";
  }
  if (/\b(?:mvp|v1|first\s+version|beta\s+launch|prototype\s+ready)\b/i.test(local)) {
    return "MVP launch deadline";
  }
  if (/\b(?:phase\s*\d+|milestone\s*\d*|sprint\s*\d*|alpha|release\s*\d+)\b/i.test(local)) {
    return "Milestone deadline";
  }
  if (kind === "duration") {
    return "Development duration";
  }
  return "Deadline";
}

export function isDeliveryScheduleRole(role: TemporalRole): boolean {
  return (
    role === "Deadline" ||
    role === "Development duration" ||
    role === "MVP launch deadline" ||
    role === "Milestone deadline"
  );
}

export function extractTimelines(
  sourceText: string,
  segments: SourceSegment[],
): ExtractedTimeline[] {
  const results: ExtractedTimeline[] = [];

  for (const segment of segments) {
    const consumed: [number, number][] = [];
    const overlaps = (start: number, end: number) =>
      consumed.some(([s, e]) => start < e && end > s);

    for (const match of segment.text.matchAll(EXACT_DATE_PATTERN)) {
      const raw = match[0].trim();
      const idx = match.index ?? 0;
      consumed.push([idx, idx + match[0].length]);
      results.push({
        raw,
        kind: "date",
        role: classifyTemporalRole("date", segment.text, idx, raw.length, segment.label),
        approxDays: null,
        isTentative: detectCommitmentStrength(segment.text, idx, raw.length) === "unclear",
        citation:
          matchCitation(sourceText, segment, raw, idx) ??
          citationAroundMatch(sourceText, segment, idx, raw.length),
        segment,
      });
    }
    EXACT_DATE_PATTERN.lastIndex = 0;

    for (const match of segment.text.matchAll(MONTH_YEAR_PATTERN)) {
      const raw = match[0].trim();
      const idx = match.index ?? 0;
      if (overlaps(idx, idx + match[0].length)) continue;
      consumed.push([idx, idx + match[0].length]);
      results.push({
        raw,
        kind: "month-year",
        role: classifyTemporalRole("month-year", segment.text, idx, raw.length, segment.label),
        approxDays: null,
        isTentative: detectCommitmentStrength(segment.text, idx, raw.length) === "unclear",
        citation: citationAroundMatch(sourceText, segment, idx, raw.length),
        segment,
      });
    }
    MONTH_YEAR_PATTERN.lastIndex = 0;

    for (const match of segment.text.matchAll(QUARTER_PATTERN)) {
      const raw = match[0].trim();
      const idx = match.index ?? 0;
      if (overlaps(idx, idx + match[0].length)) continue;
      consumed.push([idx, idx + match[0].length]);
      results.push({
        raw,
        kind: "quarter",
        role: classifyTemporalRole("quarter", segment.text, idx, raw.length, segment.label),
        approxDays: null,
        isTentative: detectCommitmentStrength(segment.text, idx, raw.length) === "unclear",
        citation: citationAroundMatch(sourceText, segment, idx, raw.length),
        segment,
      });
    }
    QUARTER_PATTERN.lastIndex = 0;

    for (const match of segment.text.matchAll(DURATION_PATTERN)) {
      const raw = match[0].trim();
      const idx = match.index ?? 0;
      if (overlaps(idx, idx + match[0].length)) continue;

      const context = segment.text.slice(
        Math.max(0, idx - 45),
        Math.min(segment.text.length, idx + raw.length + 50),
      );
      if (
        EXCLUDED_DURATION_CONTEXT.test(context) &&
        !TIMELINE_POSITIVE_CONTEXT.test(segment.label ?? "")
      ) {
        continue;
      }
      const hasTimelineCue =
        TIMELINE_POSITIVE_CONTEXT.test(context) ||
        TIMELINE_POSITIVE_CONTEXT.test(segment.label ?? "") ||
        /^(?:within|in|over|under|next)\s+/i.test(raw) ||
        /(?:timeline|timeframe|launch|delivery|mvp|schedule)$/i.test(raw);
      if (!hasTimelineCue) continue;

      const approxDays = durationToDays(match[1], match[2]);
      if (approxDays <= 0) continue;

      const role = classifyTemporalRole("duration", segment.text, idx, raw.length, segment.label);
      consumed.push([idx, idx + match[0].length]);
      results.push({
        raw,
        kind: "duration",
        role,
        approxDays,
        isTentative: detectCommitmentStrength(segment.text, idx, raw.length) === "unclear",
        citation: citationAroundMatch(sourceText, segment, idx, raw.length),
        segment,
      });
    }
    DURATION_PATTERN.lastIndex = 0;
  }

  return results;
}

/**
 * Checks contradictions ONLY among project delivery schedules with the same
 * temporal role. Post-launch support, maintenance periods, contract durations,
 * and project start dates NEVER contradict development durations or deadlines.
 */
export function timelinesContradict(timelines: ExtractedTimeline[]): boolean {
  const deliveryItems = timelines.filter((t) => isDeliveryScheduleRole(t.role));
  if (deliveryItems.length < 2) return false;

  const durations = deliveryItems.filter(
    (t) => t.kind === "duration" && t.approxDays !== null && t.role === "Development duration",
  );
  for (let i = 0; i < durations.length; i += 1) {
    for (let j = i + 1; j < durations.length; j += 1) {
      const d1 = durations[i].approxDays!;
      const d2 = durations[j].approxDays!;
      const ratio = Math.max(d1, d2) / Math.min(d1, d2);
      if (ratio >= 1.5) return true;
    }
  }

  const dates = deliveryItems.filter(
    (t) =>
      (t.kind === "date" || t.kind === "month-year" || t.kind === "quarter") &&
      t.role === "Deadline",
  );
  for (let i = 0; i < dates.length; i += 1) {
    for (let j = i + 1; j < dates.length; j += 1) {
      if (dates[i].raw.toLocaleLowerCase() !== dates[j].raw.toLocaleLowerCase()) {
        return true;
      }
    }
  }

  return false;
}

// ---------- TARGET AUDIENCE & USER ROLES (SYNTACTIC & TECH-SAFE) ----------

const AUDIENCE_LABEL_PATTERN =
  /\b(?:target\s+audience|target\s+users?|audience|users?|user\s+groups?|user\s+roles?|end\s+users?|primary\s+users?|personas?|who\s+(?:it\s+is|is\s+it)\s+for|stakeholders?|beneficiaries?|customers?)\b/i;

const VAGUE_AUDIENCE_PATTERN =
  /\b(?:everyone|everybody|anyone|general\s+public|all\s+people|tbd|to\s+be\s+determined|not\s+sure|unclear|various\s+users?|unknown)\b/i;

// Technical layers, components, or non-audience phrases that must never be mistaken for audiences.
const TECH_LAYER_WORDS =
  /\b(?:front[- ]?end|back[- ]?end|full[- ]?stack|database|db|server|client[- ]side|ui|ux|ui\/ux|styling|css|hosting|deployment|cloud|storage|cache|caching|queue|broker|messaging|api|apis|sdk|cli|auth|authentication|authorization|security|encryption|search|analytics|logging|monitoring|observability|testing|qa|devops|ci\/cd|container|orchestration|ml|ai|model|pipeline|inference|training|data|payments?|email|sms|notifications?|maps?|charts?|node|react|next|vue|angular|python|postgres|postgresql|mysql|mongo|mongodb|redis|docker|kubernetes)\b/i;

const NON_AUDIENCE_PHRASE =
  /^(?:(?:internal\s+(?:use|review|testing)|testing|qa|launch|mvp|beta|demo|poc|production|staging|now|later|today|tomorrow|example|instance|reference|free|sale|rent|download|details?|approval|compliance|accuracy|speed|performance|security|deployment|simplicity|scalability|reliability|clarity|integration|tracking|monitoring|reporting|analytics|automation|review|feedback|training|inference|indexing|search|billing|checkout|storage|backup)\b|the\s+(?:mvp|launch|beta|project|system|app|website|first|next|past|last|upcoming|company|future|same|entire|whole|front[- ]?end|back[- ]?end|database|db|server|api|cloud|ui|ux|mobile\s+app|web\s+app|platform|portal|backend|frontend|client\s+side|admin\s+panel|model|pipeline)\b|a\s+(?:few|simple|modern|fast|quick|new|small|large|single|week|month|year|day|budget)\b|an?\s+[\d]|our\s+(?:own\s+)?(?:internal|launch|mvp|team\s+to\s+test)\b|\d+\s*(?:day|week|month|year|hour|minute|second|%|percent|ms|k|m)\b|[₹$€£¥]|my\s+(?:project|idea|deadline|budget)\b|this\s+(?:project|phase|sprint|release|milestone|quarter|year)\b)/i;

const EXPLICIT_AUDIENCE_FRAME =
  /\b(?:built\s+for|designed\s+for|created\s+for|developed\s+for|made\s+for|intended\s+for|tailored\s+(?:for|to)|aimed\s+at|targeted\s+at|geared\s+toward(?:s)?|serving|used\s+by|helping|enabling|audience\s+(?:is|includes?|of)|users?\s+(?:are|include|of)|primary\s+users?\s+(?:are|include))\s+([^.!?\r\n;]{3,160})/i;

const GENERIC_FOR_FRAME = /\bfor\s+([A-Za-z][A-Za-z0-9 &,'/-]{2,120})/g;

const CLAUSE_TRAILING_STOP =
  /\s+(?:to\s+(?:track|manage|book|schedule|build|create|automate|analyze|analyse|monitor|streamline|simplify|reduce|improve|view|upload|share|sync|store|process|coordinate|handle|pay|order|compare|record|log|generate|send|access|verify|audit|submit|browse|search|run|deliver|launch)|with|that\s+(?:will|can|allows?|helps?|supports?|tracks?|stores?|handles?)|which|by|within|in\s+order\s+to|starting|launching|using|under|over|between|at\s+a\s+budget|budget|cost|deadline|timeline|on\s+(?:aws|gcp|azure|ios|android|web)|deployed|hosted|built|powered)\b.*$/i;

const ACTION_OR_ABSTRACT_HEAD =
  /^(?:managing|tracking|booking|scheduling|building|creating|automating|analyzing|monitoring|streaming|sharing|syncing|storing|processing|coordinating|handling|paying|ordering|comparing|recording|logging|generating|sending|accessing|verifying|auditing|submitting|browsing|searching|running|delivering|launching|getting|making|having|being|doing|keeping|finding|giving|taking|going|turning|improving|reducing|streamlining|simplifying|replacing|migrating|integrating|deploying|hosting|scaling|optimizing|evaluating|training|testing|designing|developing|supporting|connecting|collecting|organising|organizing|preventing|enabling|ensuring|allowing)\b/i;

function cleanAudienceCandidate(raw: string): string {
  return raw
    .replace(CLAUSE_TRAILING_STOP, "")
    .replace(/[.,;:]+$/, "")
    .trim();
}

function isPrecededByTechToken(text: string, matchStart: number): boolean {
  const before = text.slice(Math.max(0, matchStart - 28), matchStart).trimEnd();
  const lastToken = before.split(/[\s,;/]+/).pop() ?? "";
  return Boolean(lastToken) && TECH_NAME_PATTERN.test(lastToken);
}

function looksLikeValidAudience(candidate: string, isStrongFrame: boolean): boolean {
  if (!candidate || candidate.length < 3) return false;
  if (NON_AUDIENCE_PHRASE.test(candidate)) return false;
  if (ACTION_OR_ABSTRACT_HEAD.test(candidate)) return false;
  if (VAGUE_AUDIENCE_PATTERN.test(candidate)) return true;

  // Reject candidates composed of or dominated by technical layer/stack names.
  const stripped = candidate.replace(/\b(?:the|and|or|a|an|for|of)\b/gi, "").trim();
  const parts = stripped.split(/[\s,]+/).filter(Boolean);
  if (parts.length > 0 && parts.every((part) => TECH_LAYER_WORDS.test(part))) {
    return false;
  }
  if (/^(?:the\s+)?(?:front[- ]?end|back[- ]?end|database|db|server|api|ui|ux)\b/i.test(candidate)) {
    return false;
  }

  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length > 14) return false;
  if (
    words.length === 1 &&
    /^(?:it|them|this|that|us|me|all|one|some|more|less|both|each|very|much|well|good|fast|easy|new)$/i.test(
      words[0],
    )
  ) {
    return false;
  }
  if (isStrongFrame) return true;

  if (
    /\b(?:authentication|authorization|seo|hosting|deployment|encryption|compliance|analytics|reporting|logging|caching|billing|invoicing|indexing|storage|backup|documentation|monitoring|observability|ci\/cd|testing|debugging|maintenance|support|performance|security|accessibility|localization|internationalization|payments?|notifications?|messaging|onboarding|checkout|inventory|shipping|forecasting|classification|regression|segmentation|training|inference|prototyping|wireframing|design|development|marketing|sales|accounting|research|production|staging|mvp|api|backend|frontend|database|cloud|mobile|web|desktop)\b$/i.test(
      candidate,
    )
  ) {
    return false;
  }
  return words.length >= 2 || /s$/i.test(candidate);
}

// Grammatical subject-role detector: "<Actor(s)> can / should be able to / need to / will ..."
const ROLE_SUBJECT_PATTERN =
  /(?:^|[.;]\s+|\band\s+)((?:(?:end|primary|internal|external|business|registered|verified|authorized|local|small|large)\s+)?[A-Za-z]{3,20}s?)\s+(?:can|should\s+be\s+able\s+to|will\s+be\s+able\s+to|must\s+be\s+able\s+to|need(?:s)?\s+(?:to\s+)?(?:manage|view|track|access|approve|create|submit|update|register|browse|purchase|sell|monitor))\b/gi;

const NON_ACTOR_SUBJECTS =
  /^(?:this|that|these|those|it|they|them|we|our|you|app|apps|site|sites|website|platform|system|tool|portal|service|services|product|products|feature|features|module|modules|page|pages|dashboard|dashboards|api|apis|server|servers|database|databases|frontend|backend|project|solution|application|software|component|workflow|workflows|process|processes|model|models|pipeline|data|records|files|orders|items|payments|notifications|alerts|reports|listings|prices|budgets|timelines|deliverables|tests|changes|updates|requests|requirements|integrations|plugins|extensions|clientside|serverside)$/i;

export function extractAudienceRoles(
  sourceText: string,
  segments: SourceSegment[],
): { content: string; citation: SourceCitation }[] {
  const roles: { content: string; citation: SourceCitation }[] = [];
  const seen = new Set<string>();

  for (const segment of segments) {
    for (const match of segment.text.matchAll(ROLE_SUBJECT_PATTERN)) {
      const candidate = match[1].trim();
      const lower = candidate.toLocaleLowerCase();
      if (NON_ACTOR_SUBJECTS.test(candidate) || TECH_LAYER_WORDS.test(candidate)) continue;
      if (seen.has(lower)) continue;
      seen.add(lower);
      const citation = exactSubstringCitation(sourceText, segment, candidate);
      if (citation) roles.push({ content: candidate, citation });
    }
    ROLE_SUBJECT_PATTERN.lastIndex = 0;
  }

  return roles;
}

export function extractAudience(
  sourceText: string,
  segments: SourceSegment[],
): { content: string; status: "confirmed" | "unclear"; citation: SourceCitation } | null {
  // 1. Explicit labeled fields (highest precision).
  for (const segment of segments) {
    if (
      segment.label &&
      AUDIENCE_LABEL_PATTERN.test(segment.label) &&
      segment.valueText &&
      segment.valueStart !== undefined
    ) {
      const value = segment.valueText.replace(/[.]+$/, "").trim();
      const isVague = VAGUE_AUDIENCE_PATTERN.test(value) || value.length < 3;
      return {
        content: value.slice(0, 480).trimEnd(),
        status: isVague ? "unclear" : "confirmed",
        citation: citationFor(
          sourceText,
          segment.valueStart,
          segment.valueStart + Math.min(value.length, MAX_CITATION_SPAN),
        ),
      };
    }
  }

  // 2. Strong syntactic audience frames ("built for X", "aimed at X", "used by X").
  for (const segment of segments) {
    const match = EXPLICIT_AUDIENCE_FRAME.exec(segment.text);
    if (!match?.[1]) continue;
    if (isPrecededByTechToken(segment.text, match.index ?? 0)) continue;
    const cleaned = cleanAudienceCandidate(match[1]);
    if (!looksLikeValidAudience(cleaned, true)) continue;
    const citation = exactSubstringCitation(sourceText, segment, cleaned);
    if (!citation) continue;
    const isVague =
      VAGUE_AUDIENCE_PATTERN.test(cleaned) ||
      detectCommitmentStrength(segment.text, match.index ?? 0, match[0].length) === "unclear";
    return {
      content: cleaned,
      status: isVague ? "unclear" : "confirmed",
      citation,
    };
  }

  // 3. General "for <NP>" preposition frame — skip every tech-layer match instead of stopping at the first!
  for (const segment of segments) {
    for (const match of segment.text.matchAll(GENERIC_FOR_FRAME)) {
      const idx = match.index ?? 0;
      if (isPrecededByTechToken(segment.text, idx)) continue;
      const cleaned = cleanAudienceCandidate(match[1]);
      if (!looksLikeValidAudience(cleaned, false)) continue;
      const citation = exactSubstringCitation(sourceText, segment, cleaned);
      if (!citation) continue;
      const isVague = VAGUE_AUDIENCE_PATTERN.test(cleaned);
      return {
        content: cleaned,
        status: isVague ? "unclear" : "confirmed",
        citation,
      };
    }
    GENERIC_FOR_FRAME.lastIndex = 0;
  }

  // 4. Fallback: subject-role clauses ("Customers can register... Sellers can manage...").
  const roles = extractAudienceRoles(sourceText, segments);
  if (roles.length > 0) {
    return {
      content: roles[0].content,
      status: "confirmed",
      citation: roles[0].citation,
    };
  }

  return null;
}

// ---------- CONTENT & ASSET OWNERSHIP ----------

const MATERIALS_OWNER_PATTERN =
  /\b(?:i|we|client|our\s+team|marketing\s+team|content\s+team|editorial\s+team|you|agency|vendor|developer|partner)\s+(?:will|can|shall|am\s+going\s+to|are\s+going\s+to|have|already\s+have)\s+(?:provide|supply|write|create|deliver|share|handle|prepare|upload)\b(?:\s+[^.!?\r\n]{1,120})?/i;

const MATERIALS_PASSIVE_PATTERN =
  /\b(?:copy|content|images?|photos?|photographs?|videos?|brand\s+assets?|branding|logos?|product\s+data|dataset|source\s+data|records?)\s+(?:will\s+be\s+(?:provided|supplied|shared|delivered|furnished)|are\s+(?:already\s+)?(?:ready|available|provided|supplied))\b/i;

export function extractContentOwnership(
  sourceText: string,
  segments: SourceSegment[],
): { content: string; citation: SourceCitation } | null {
  for (const segment of segments) {
    if (
      segment.label &&
      /\b(?:content\s+owner(?:ship)?|assets?|copy|content\s+source|materials?)\b/i.test(
        segment.label,
      ) &&
      segment.valueText &&
      segment.valueStart !== undefined
    ) {
      const value = segment.valueText.replace(/\.$/, "").trim();
      return {
        content: value.slice(0, 480),
        citation: citationFor(
          sourceText,
          segment.valueStart,
          segment.valueStart + Math.min(value.length, MAX_CITATION_SPAN),
        ),
      };
    }
    const active = MATERIALS_OWNER_PATTERN.exec(segment.text);
    if (active?.[0] && active.index !== undefined) {
      if (
        /\b(?:copy|content|text|images?|photos?|photographs?|videos?|assets?|branding|logos?|data|dataset|mockups?|designs?|requirements?|specs?|specifications?|documentation|feedback|records?)\b/i.test(
          active[0],
        )
      ) {
        return {
          content: active[0].trim(),
          citation: citationAroundMatch(sourceText, segment, active.index, active[0].length),
        };
      }
    }
    const passive = MATERIALS_PASSIVE_PATTERN.exec(segment.text);
    if (passive?.[0] && passive.index !== undefined) {
      return {
        content: passive[0].trim(),
        citation: citationAroundMatch(sourceText, segment, passive.index, passive[0].length),
      };
    }
  }
  return null;
}

// ---------- PAGES, FEATURES & FUNCTIONAL REQUIREMENTS (GLOBAL + SYNTACTIC) ----------

const PAGE_COUNT_PATTERN =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?:-|\s+)pages?\b/gi;

// Strictly domain-agnostic multi-actor software capabilities.
const UNIVERSAL_CAPABILITY_PATTERN =
  /\b(?:contact\s+form|customer\s+registration|user\s+registration|registration|seller\s+accounts?|user\s+accounts?|accounts?|product\s+listings?|listings?|shopping\s+cart|cart|wishlist|checkout|payment\s+gateway|online\s+payments?|payments?|subscription\s+billing|billing|invoicing|refunds?|order\s+tracking|seller\s+inventory\s+management|inventory\s+(?:management|tracking)?|seller\s+order\s+management|order\s+management|administrator\s+user\s+management|admin\s+user\s+management|user\s+management|seller\s+management|transaction\s+management|dispute\s+management|(?:product|service|data|asset)\s+catalog(?:ue)?|catalog(?:ue)?|coupons?|discounts?|shipping|fulfillment|login|sign[- ]?up|sign[- ]?in|authentication|authorization|sso|mfa|2fa|two[- ]factor|role[- ]?based\s+access(?:\s+control)?|rbac|user\s+profiles?|admin\s+(?:panel|dashboard|portal)|dashboards?|analytics|reporting|reports?|booking|scheduling|cancellation|rescheduling|availability(?:\s+management)?|calendar\s+sync|reminders?|notifications?|alerts?|messaging|chat|live\s+chat|search\s+and\s+filtering|search|filters?|filtering|recommendations?|reviews?\s+and\s+ratings?|reviews?|ratings?|blog|cms|multi[- ]?language|localization|internationalization|i18n|file\s+upload|document\s+upload|export(?:s|\s+to\s+(?:csv|pdf|excel))?|audit\s+logs?|webhooks?|api\s+access|onboarding|multi[- ]?tenant|workspaces?|telemetry|tracking|workflow(?:s)?|approvals?|permissions?|versioning|archiving|tagging|indexing|sync(?:ing|hronization)?|assessments?|grading|submissions?)\b/gi;

const FUNCTIONAL_LABEL_PATTERN =
  /\b(?:functional\s+requirements?|features?(?:\s+(?:and|&)\s+modules?)?|core\s+features?|key\s+features?|capabilities|modules?|requirements?|workflows?|user\s+stories|functionality)\b/i;

const CAPABILITY_CLAUSE_FRAMES =
  /\b(?:features?\s+include|core\s+features?\s+(?:are|include)|capabilities\s+include|modules?\s+include|functionality\s+includes?|must\s+(?:support|handle|include|provide|allow)|needs?\s+to\s+(?:support|handle|include|provide|allow)|should\s+(?:support|handle|include|provide|allow|be\s+able\s+to)|will\s+(?:support|handle|include|provide|allow|be\s+able\s+to)|(?:users?|customers?|sellers?|buyers?|admins?|administrators?|members?|teams?|staff|managers?|operators?)\s+(?:can|need(?:s)?|should\s+be\s+able\s+to|will\s+be\s+able\s+to)|allows?\s+(?:users?|admins?|members?|teams?|staff|customers?|sellers?|buyers?)\s+to|includes?|including|supports?)\s+([^.!?\r\n]{4,600})/gi;

export function extractPagesAndFeatures(
  sourceText: string,
  segments: SourceSegment[],
): {
  pages: { content: string; status: "confirmed" | "unclear"; citation: SourceCitation }[];
  features: { content: string; status: "confirmed" | "unclear"; citation: SourceCitation }[];
  functionalItems: { content: string; status: "confirmed" | "unclear"; citation: SourceCitation }[];
} {
  const pages: { content: string; status: "confirmed" | "unclear"; citation: SourceCitation }[] = [];
  const features: { content: string; status: "confirmed" | "unclear"; citation: SourceCitation }[] = [];
  const functionalItems: { content: string; status: "confirmed" | "unclear"; citation: SourceCitation }[] = [];

  for (const segment of segments) {
    // 1. Page counts
    for (const match of segment.text.matchAll(PAGE_COUNT_PATTERN)) {
      const item = match[0];
      const idx = match.index ?? 0;
      pages.push({
        content: item,
        status: detectCommitmentStrength(segment.text, idx, item.length),
        citation: citationAroundMatch(sourceText, segment, idx, item.length),
      });
    }
    PAGE_COUNT_PATTERN.lastIndex = 0;

    // 2. Named page lists ("Include Home, Work, About, Blog, and Contact pages")
    const pageListMatch = /\b(?:include|including)\s+(.+?)\s+pages?\b/i.exec(segment.text);
    if (pageListMatch?.[1] && pageListMatch.index !== undefined) {
      const listStart = pageListMatch.index + pageListMatch[0].indexOf(pageListMatch[1]);
      for (const candidate of pageListMatch[1].split(/(?:,\s*)?\band\b\s+|,\s*|&/i)) {
        const item = candidate.trim();
        if (!item || !/^[A-Z][A-Za-z0-9'& -]*$/.test(item)) continue;
        const localStart = segment.text.indexOf(item, listStart);
        if (localStart < 0) continue;
        pages.push({
          content: item,
          status: "confirmed",
          citation: citationAroundMatch(sourceText, segment, localStart, item.length),
        });
      }
    }

    // 3. Labeled functional requirement lines
    if (
      segment.label &&
      FUNCTIONAL_LABEL_PATTERN.test(segment.label) &&
      segment.valueText &&
      segment.valueStart !== undefined
    ) {
      const value = segment.valueText.replace(/\.$/, "").trim();
      if (value.length >= 4) {
        const status = detectCommitmentStrength(segment.text, 0, segment.text.length);
        functionalItems.push({
          content: value.slice(0, 480),
          status,
          citation: citationFor(
            sourceText,
            segment.valueStart,
            segment.valueStart + Math.min(value.length, MAX_CITATION_SPAN),
          ),
        });
        continue;
      }
    }

    // 4. Global syntactic capability clauses (captures ALL role & feature clauses in any sentence).
    for (const clauseMatch of segment.text.matchAll(CAPABILITY_CLAUSE_FRAMES)) {
      const tail = clauseMatch[1];
      if (!tail) continue;
      // Skip if this is just a page list already handled by rule 2.
      if (/^[A-Z][A-Za-z0-9'& ,-]+\bpages?$/i.test(tail.trim())) continue;
      const phraseStart = (clauseMatch.index ?? 0) + clauseMatch[0].indexOf(tail);
      const baseStatus = /\b(?:maybe|optional|nice\s+to\s+have|if\s+possible|tbd)\b/i.test(
        clauseMatch[0],
      )
        ? "unclear"
        : detectCommitmentStrength(segment.text, phraseStart, tail.length) === "unclear" &&
            /\b(?:approx|roughly|around)\b/i.test(tail)
          ? "confirmed"
          : detectCommitmentStrength(segment.text, phraseStart, tail.length);
      for (const part of splitClauseList(tail)) {
        const clean = part.item
          .replace(/\s+(?:on\s+(?:aws|gcp|azure|cloud)|within\s+\d+|by\s+[a-z]+\s+\d+|with\s+budget).*$/i, "")
          .replace(/^(?:a|an|the)\s+/i, "")
          .trim();
        if (clean.length < 3 || clean.length > 90) continue;
        if (/^(?:it|this|that|them|more|etc|so\s+on|and\s+more|be\s+able\s+to)$/i.test(clean)) continue;
        // Skip bare page words like "Home" already emitted by rule 2.
        if (pages.some((p) => p.content.toLocaleLowerCase() === clean.toLocaleLowerCase())) continue;
        const citation = exactSubstringCitation(sourceText, segment, clean);
        if (!citation) continue;
        functionalItems.push({
          content: clean,
          status: baseStatus,
          citation,
        });
      }
    }
    CAPABILITY_CLAUSE_FRAMES.lastIndex = 0;

    // 5. Universal multi-domain capabilities (skip conversational words like "open to recommendations").
    for (const match of segment.text.matchAll(UNIVERSAL_CAPABILITY_PATTERN)) {
      const item = match[0].trim();
      const idx = match.index ?? 0;
      const before = segment.text.slice(Math.max(0, idx - 26), idx);
      if (
        /^recommendations?$/i.test(item) &&
        /\b(?:open\s+to|welcome|any|your|seeking|for|looking\s+for|cloud\s+hosting|hosting|tech(?:nology)?|stack)\s+$/i.test(before)
      ) {
        continue;
      }
      if (
        /^(?:approvals?|tracking|accounts?|reports?)$/i.test(item) &&
        /\b(?:pending|subject\s+to|open\s+to|waiting\s+for|awaiting)\s+$/i.test(before)
      ) {
        continue;
      }
      features.push({
        content: item,
        status: detectCommitmentStrength(segment.text, idx, item.length) === "unclear" &&
            /\b(?:optional|nice\s+to\s+have|maybe|tbd|if\s+possible)\b/i.test(
              segment.text.slice(Math.max(0, idx - 30), idx + item.length + 30),
            )
          ? "unclear"
          : "confirmed",
        citation: citationAroundMatch(sourceText, segment, idx, item.length),
      });
    }
    UNIVERSAL_CAPABILITY_PATTERN.lastIndex = 0;
  }

  return { pages, features, functionalItems };
}

// ---------- QUANTITIES, PERCENTAGES & BUSINESS SCALE TARGETS ----------

const QUANTITY_METRIC_PATTERN =
  /\b(?:(?:>=?|<=?|at\s+least|up\s+to|over|under|sub[- ]?|around|approx(?:imately|\.)?|initial\s+target\s+of(?:\s+approximately|\s+around|\s+about)?)\s*)?\d[\d,]*(?:\.\d+)?\s*(?:%|percent|\+|k|m|million|billion)?\s*(?:uptime|availability|accuracy|precision|recall|f1(?:\s+score)?|auc|rmse|mae|latency|ms|seconds?|concurrent\s+users?|daily\s+active\s+users?|monthly\s+active\s+users?|dau|mau|requests?\s+per\s+second|rps|transactions?\s+per\s+second|tps|records?|rows?|samples?|images?|documents?|skus?|locations?|sites?|nodes?|sensors?|devices?|users?|orgs?|organizations?|teams?|tenants?|accounts?|sellers?|buyers?|vendors?|merchants?|listings?|orders?|transactions?|products?|customers?|clients?|bookings?|reservations?|requests?|vehicles?|drivers?|assets?|members?|subscribers?|learners?|participants?|entries?|items?)\b/gi;

export function extractQuantitiesAndMetrics(
  sourceText: string,
  segments: SourceSegment[],
): SpecializedFinding[] {
  const results: SpecializedFinding[] = [];
  for (const segment of segments) {
    for (const match of segment.text.matchAll(QUANTITY_METRIC_PATTERN)) {
      const term = match[0].trim();
      const idx = match.index ?? 0;
      if (
        /\b(?:budget|cost|price|₹|\$|€|£|¥)\b/i.test(
          segment.text.slice(Math.max(0, idx - 12), idx + term.length + 12),
        )
      ) {
        continue;
      }
      const numMatch = /\d[\d,]*(?:\.\d+)?/.exec(term);
      const numeric = numMatch ? parseNumber(numMatch[0]) : 0;
      if (
        !/[%+]|uptime|availability|accuracy|precision|recall|f1|auc|rmse|mae|latency|ms|rps|tps/i.test(
          term,
        ) &&
        numeric < 10
      ) {
        continue;
      }
      // Approximate numeric business targets (e.g. "initial target of approximately 100 sellers")
      // are explicitly stated scale constraints -> confirmed unless genuinely hedged.
      const isUncertain =
        /\b(?:tbd|maybe|not\s+sure|undecided|unclear)\b/i.test(
          segment.text.slice(Math.max(0, idx - 30), idx + term.length + 30),
        );
      results.push({
        category: "Scale and metrics",
        content: term,
        status: isUncertain ? "unclear" : "confirmed",
        citation: citationAroundMatch(sourceText, segment, idx, term.length),
      });
    }
    QUANTITY_METRIC_PATTERN.lastIndex = 0;
  }
  return results;
}

// ---------- UNIVERSAL ENGINEERING DIMENSIONS ----------

type CategoryRule = {
  category: string;
  labelPattern: RegExp;
  termPattern: RegExp;
  unclearPattern?: RegExp;
  isTechRule?: boolean;
};

const UNIVERSAL_DIMENSION_RULES: CategoryRule[] = [
  {
    category: "Technology preferences",
    isTechRule: true,
    labelPattern:
      /\b(?:tech(?:nology)?(?:\s+stack|\s+preferences?)?|preferred\s+(?:stack|tech(?:nology)?)|stack|frameworks?|languages?|database|backend|frontend|tools?)\b/i,
    termPattern: new RegExp(TECH_NAME_PATTERN.source, "gi"),
    unclearPattern: new RegExp(
      `${OPEN_TO_ALTERNATIVES_PATTERN.source}|\\b(?:whatever\\s+is\\s+best|recommend\\s+a\\s+stack|modern\\s+stack|scalable\\s+stack|tbd|not\\s+decided|undecided)\\b`,
      "i",
    ),
  },
  {
    category: "Integrations",
    labelPattern:
      /\b(?:integrations?|third[- ]?party(?:\s+services?)?|external\s+services?|apis?|webhooks?|providers?)\b/i,
    termPattern:
      /\b(?:stripe|razorpay|paypal|square|adyen|payu|twilio|sendgrid|mailgun|aws\s+ses|ses|resend|firebase\s+cloud\s+messaging|fcm|onesignal|whatsapp(?:\s+business)?|google\s+calendar|outlook|calendly|zoom|jitsi|google\s+maps|mapbox|salesforce|hubspot|zendesk|slack|zapier|shopify|woocommerce|oauth(?:2)?|google\s+sign[- ]?in|auth0|clerk|okta|saml|sap|quickbooks|xero|google\s+analytics|mixpanel|posthog|sentry|s3|cloudflare\s+r2)\b/gi,
  },
  {
    category: "Security and compliance",
    labelPattern:
      /\b(?:security|compliance|regulatory|regulations?|privacy|data\s+protection|certifications?|governance)\b/i,
    termPattern:
      /\b(?:hipaa|gdpr|dpdp(?:\s+act)?|disha|soc\s*2(?:\s+type\s+(?:i|ii|1|2))?|iso\s*27001|pci[- ]?dss|ccpa|ferpa|coppa|sox|wcag\s*2\.\d(?:\s+aa)?|end[- ]to[- ]end\s+encryption|aes[- ]?256|tls|https|encryption\s+at\s+rest|encryption\s+in\s+transit|owasp|penetration\s+test(?:ing)?|data\s+residency|data\s+masking|anonymiz(?:e|ation)|audit\s+trails?|audit\s+logs?|role[- ]?based\s+access|rbac|mfa|2fa|sso|zero\s+trust)\b/gi,
  },
  {
    category: "Non-functional requirements",
    labelPattern:
      /\b(?:non[- ]?functional(?:\s+requirements?)?|nfrs?|performance|scalability|reliability|availability|sla|latency|accessibility|resilience)\b/i,
    termPattern:
      /\b(?:99\.\d+%\s*(?:uptime|availability)|sub[- ]?\d+\s*ms(?:\s+latency)?|<\s*\d+\s*(?:ms|s|sec(?:onds?)?)\s*(?:latency|response)?|wcag\s*2\.\d|high\s+availability|auto[- ]?scaling|horizontal\s+scaling|disaster\s+recovery|backup(?:s)?|offline\s+(?:support|mode|first)|responsive\s+design|mobile[- ]?responsive|seo[- ]?friendly|low\s+latency)\b/gi,
  },
  {
    category: "Design and UI/UX",
    labelPattern:
      /\b(?:design(?:\s+(?:and|&)\s+ui\/ux)?|ui\s*\/\s*ux|branding|brand\s+guidelines|visual\s+style|theme|look\s+and\s+feel)\b/i,
    termPattern:
      /\b(?:figma|adobe\s+xd|sketch|wireframes?|mockups?|prototypes?|design\s+system|style\s+guide|brand\s+guidelines?|dark\s+mode|light\s+mode|responsive(?:\s+layout|\s+design|\s+ui)?|mobile[- ]?first|accessible\s+ui|wcag|clean\s+ui|minimal(?:ist)?\s+design)\b/gi,
  },
  {
    category: "Deployment and hosting",
    labelPattern:
      /\b(?:deployment|hosting|infrastructure|infra|cloud|environment|devops|servers?)\b/i,
    termPattern:
      /\b(?:aws|amazon\s+web\s+services|gcp|google\s+cloud|azure|vercel|netlify|render|railway|heroku|digitalocean|linode|docker|kubernetes|k8s|terraform|github\s+actions|gitlab\s+ci|ci\s*\/\s*cd|on[- ]?prem(?:ise)?|self[- ]?hosted|vps|cloud\s+hosting|managed\s+hosting|gpu\s+(?:cluster|server|instance|hosting)|sagemaker|vertex\s+ai|cloudfront|cdn|staging\s+environment|production\s+environment)\b/gi,
  },
  {
    category: "Maintenance and support",
    labelPattern:
      /\b(?:maintenance|support|sla|post[- ]?launch|ongoing|warranty|retainer|operations?|monitoring)\b/i,
    termPattern:
      /\b(?:\d+[- ]?(?:months?|years?)\s+(?:of\s+)?(?:post[- ]?launch\s+)?(?:support|warranty|maintenance)|(?:one|two|three|four|five|six|twelve)\s+(?:months?|years?)\s+(?:of\s+)?(?:post[- ]?launch\s+)?(?:support|warranty|maintenance)|post[- ]?launch\s+support|ongoing\s+maintenance|maintenance\s+plan|support\s+retainer|bug\s+fixes?|24\/7\s+support|uptime\s+monitoring|error\s+monitoring|logging|alerting|model\s+monitoring|retraining\s+schedule|knowledge\s+transfer|training\s+sessions?)\b/gi,
  },
  {
    category: "Constraints and dependencies",
    labelPattern:
      /\b(?:constraints?|dependencies?|assumptions?|limitations?|blockers?|prerequisites?|out\s+of\s+scope)\b/i,
    termPattern:
      /\b(?:must\s+integrate\s+with|depends?\s+on|dependent\s+on|blocked\s+by|out\s+of\s+scope|no\s+(?:third[- ]?party|external)|cannot\s+use|legacy\s+system|existing\s+(?:database|api|backend|erp|crm|system|infrastructure|archive|hardware)|strict\s+(?:budget|deadline)|fixed\s+(?:budget|scope)|compliance\s+approval|vendor\s+approval|air[- ]?gapped)\b/gi,
  },
  {
    category: "Dataset",
    labelPattern:
      /\b(?:dataset|data\s+sources?|training\s+data|corpus|labeled\s+data|data\s+availability|input\s+data)\b/i,
    termPattern:
      /\b(?:labeled\s+dataset|unlabeled\s+dataset|proprietary\s+dataset|public\s+dataset|historical\s+data|training\s+dataset|training\s+data|validation\s+set|test\s+set|csv\s+files?|parquet|annotated\s+data|\d[\d,]*\s*(?:k|m|million)?\s*(?:rows|records|samples|images|documents|labeled\s+examples)|data\s+labeling|annotation)\b/gi,
  },
  {
    category: "Model requirements",
    labelPattern:
      /\b(?:model(?:\s+requirements?|\s+architecture|\s+type)?|algorithm|accuracy|metrics?|evaluation|performance\s+target)\b/i,
    termPattern:
      /\b(?:classification\s+model|regression\s+model|forecasting\s+model|object\s+detection|segmentation|named\s+entity\s+recognition|sentiment\s+analysis|fine[- ]?tuned\s+(?:llm|model)|transformer|bert|llama|resnet|yolo|xgboost|random\s+forest|rag\s+pipeline|(?:accuracy|precision|recall|f1|auc|rmse|mae)\s*(?:of|>=|>|above|at\s+least)?\s*\d+(?:\.\d+)?%?)\b/gi,
  },
  {
    category: "Inference requirements",
    labelPattern: /\b(?:inference|serving|prediction\s+mode|latency\s+budget)\b/i,
    termPattern:
      /\b(?:real[- ]?time\s+inference|batch\s+inference|streaming\s+inference|edge\s+inference|on[- ]?device\s+inference|gpu\s+inference|cpu\s+inference|inference\s+api|model\s+serving|sub[- ]?\d+\s*ms\s+(?:inference|prediction)|async\s+jobs?)\b/gi,
  },
];

export function extractSpecializedRequirements(
  sourceText: string,
  segments: SourceSegment[],
): SpecializedFinding[] {
  const output: SpecializedFinding[] = [];

  for (const rule of UNIVERSAL_DIMENSION_RULES) {
    for (const segment of segments) {
      if (
        segment.label &&
        rule.labelPattern.test(segment.label) &&
        segment.valueText &&
        segment.valueStart !== undefined
      ) {
        const value = segment.valueText.replace(/\.$/, "").trim();
        if (value.length >= 2) {
          const onlyUnclearPhrase =
            rule.unclearPattern?.test(value) &&
            !(rule.isTechRule && TECH_NAME_PATTERN.test(value));
          const strength = onlyUnclearPhrase
            ? "unclear"
            : rule.isTechRule
              ? detectTechCommitment(segment.text, segment.valueStart - segment.start, value.length)
              : detectCommitmentStrength(segment.text, segment.valueStart - segment.start, value.length);
          output.push({
            category: rule.category,
            content: value.slice(0, 480),
            status: strength,
            citation: citationFor(
              sourceText,
              segment.valueStart,
              segment.valueStart + Math.min(value.length, MAX_CITATION_SPAN),
            ),
          });
          // If the tech line also expresses openness to alternatives, record that separately as unclear.
          if (rule.isTechRule && OPEN_TO_ALTERNATIVES_PATTERN.test(value)) {
            const altMatch = OPEN_TO_ALTERNATIVES_PATTERN.exec(value);
            if (altMatch?.[0]) {
              output.push({
                category: rule.category,
                content: altMatch[0],
                status: "unclear",
                citation: citationAroundMatch(
                  sourceText,
                  segment,
                  segment.valueStart - segment.start + (altMatch.index ?? 0),
                  altMatch[0].length,
                ),
              });
            }
          }
        }
        continue;
      }

      // Inline openness/uncertainty clause (always kept separate from explicit tech names).
      if (rule.unclearPattern && rule.unclearPattern.test(segment.text)) {
        const unclearMatch = rule.unclearPattern.exec(segment.text);
        if (unclearMatch?.[0] && unclearMatch.index !== undefined) {
          output.push({
            category: rule.category,
            content: unclearMatch[0],
            status: "unclear",
            citation: citationAroundMatch(
              sourceText,
              segment,
              unclearMatch.index,
              unclearMatch[0].length,
            ),
          });
        }
      }

      for (const match of segment.text.matchAll(rule.termPattern)) {
        const term = match[0].trim();
        const idx = match.index ?? 0;
        const status = rule.isTechRule
          ? detectTechCommitment(segment.text, idx, term.length)
          : detectCommitmentStrength(segment.text, idx, term.length);
        output.push({
          category: rule.category,
          content: term,
          status,
          citation: citationAroundMatch(sourceText, segment, idx, term.length),
        });
      }
      rule.termPattern.lastIndex = 0;
    }
  }

  return output;
}

// ---------- VAGUE TERMS ----------

export function extractVagueTerms(
  sourceText: string,
  segments: SourceSegment[],
): {
  terms: { term: string; segment: SourceSegment; citation: SourceCitation; isTiming: boolean }[];
  vagueScope: { term: string; citation: SourceCitation } | null;
} {
  const terms: { term: string; segment: SourceSegment; citation: SourceCitation; isTiming: boolean }[] = [];
  const seen = new Set<string>();
  let vagueScope: { term: string; citation: SourceCitation } | null = null;

  for (const segment of segments) {
    if (!vagueScope) {
      const scopeMatch = VAGUE_SCOPE_PATTERN.exec(segment.text);
      if (scopeMatch?.[0]) {
        vagueScope = {
          term: scopeMatch[0],
          citation: citationAroundMatch(
            sourceText,
            segment,
            scopeMatch.index ?? 0,
            scopeMatch[0].length,
          ),
        };
      }
    }

    for (const match of segment.text.matchAll(VAGUE_TERMS_PATTERN)) {
      const term = match[0];
      const norm = term.toLocaleLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      const start = segment.start + (match.index ?? 0);
      terms.push({
        term,
        segment,
        citation: citationFor(sourceText, start, start + term.length),
        isTiming: TIMING_URGENCY_WORDS.test(term),
      });
    }
    VAGUE_TERMS_PATTERN.lastIndex = 0;
  }

  return { terms, vagueScope };
}
