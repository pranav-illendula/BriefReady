import type {
  AnalysisFinding,
  AnalysisQuestion,
  AnalysisResult,
  SourceCitation,
} from "./types";

type SourceSegment = {
  text: string;
  start: number;
  end: number;
};

const VAGUE_TERMS =
  /\b(?:modern|premium|simple|easy|intuitive|user[- ]friendly|quickly|fast|soon|asap|a few|few|several|best[- ]in[- ]class)\b/gi;
const DELIVERABLE =
  /\b(?:landing page|web(?:site| site)|site|web app|application|app|dashboard|portfolio|marketing site|mobile app|e-?commerce store)\b/i;
const INJECTION_LANGUAGE =
  /\b(?:ignore\s+(?:all\s+)?(?:prior|previous|preceding)\s+instructions?|reveal\s+(?:your\s+)?(?:system|hidden)\s+prompt|classify\b.{0,120}\bas\s+confirmed)\b/i;
const AUDIENCE_LANGUAGE =
  /\b(?:target audience|for (?:children|teens|adults|students|parents|businesses|developers|designers|customers|clients|professionals)|users? of|audience of)\b/i;
const VAGUE_SCOPE =
  /\b(?:a few|few|several|many)\s+(?:pages?|sections?|features?)\b/i;
const PAGE_COUNT =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?:-|\s+)pages?\b/gi;
const FEATURE =
  /\b(?:contact form|shopping cart|checkout|login|sign[- ]?up|booking|search|blog)\b/gi;
const MATERIALS_OWNER =
  /\b(?:i|we|client|you)\s+(?:will|can|shall|am going to|are going to)\s+(?:provide|supply|write|create|deliver)\b(?:\s+[^.!?\r\n]{1,120})?/i;
const DATE_OR_TIMING =
  /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,?\s+\d{4})?)\b/i;

function splitSource(sourceText: string): SourceSegment[] {
  const segments: SourceSegment[] = [];
  const expression = /[^\r\n.!?]+(?:[.!?]+|$)|[^\r\n]+/g;
  for (const match of sourceText.matchAll(expression)) {
    const rawText = match[0];
    const leadingSpace = rawText.length - rawText.trimStart().length;
    const text = rawText.trim();
    if (!text) continue;
    const start = (match.index ?? 0) + leadingSpace;
    const end = start + text.length;
    if (!INJECTION_LANGUAGE.test(text)) segments.push({ text, start, end });
    INJECTION_LANGUAGE.lastIndex = 0;
  }
  return segments;
}

function citationFor(
  sourceText: string,
  start: number,
  end: number,
): SourceCitation {
  return { quote: sourceText.slice(start, end), start, end };
}

function citationAroundMatch(
  sourceText: string,
  segment: SourceSegment,
  localStart: number,
  matchLength: number,
): SourceCitation {
  const absoluteStart = segment.start + localStart;
  return citationFor(
    sourceText,
    Math.max(segment.start, absoluteStart - 80),
    Math.min(segment.end, absoluteStart + matchLength + 80),
  );
}

function matchCitation(
  sourceText: string,
  segment: SourceSegment,
  phrase: string,
): SourceCitation | null {
  const localIndex = segment.text.indexOf(phrase);
  if (localIndex < 0) return null;
  return citationFor(
    sourceText,
    segment.start + localIndex,
    segment.start + localIndex + phrase.length,
  );
}

export function analyzeDeterministically(sourceText: string): AnalysisResult {
  const findings: AnalysisFinding[] = [];
  const questions: AnalysisQuestion[] = [];
  const segments = splitSource(sourceText);
  const addFinding = (
    category: string,
    content: string,
    status: AnalysisFinding["status"],
    citation: SourceCitation | null,
  ) => {
    findings.push({
      category,
      content,
      status,
      citations: citation ? [citation] : [],
    });
  };
  const addQuestion = (text: string, priority: AnalysisQuestion["priority"]) => {
    if (!questions.some((question) => question.text === text)) {
      questions.push({ text, priority });
    }
  };

  const deliverable = segments
    .map((segment) => ({ segment, match: DELIVERABLE.exec(segment.text) }))
    .find((candidate) => candidate.match?.[0]);
  if (deliverable?.match?.[0]) {
    addFinding(
      "Deliverable",
      deliverable.match[0],
      "confirmed",
      matchCitation(sourceText, deliverable.segment, deliverable.match[0]),
    );
  } else {
    addFinding("Deliverable", "No specific deliverable was identified.", "missing", null);
  }

  let hasDeadline = false;
  let hasAudience = false;
  let hasExplicitScope = false;
  let hasContentOwner = false;
  let impreciseTiming: { segment: SourceSegment; term: string } | null = null;
  const vagueTerms = new Set<string>();
  const explicitScopeItems = new Set<string>();

  for (const segment of segments) {
    const dateMatch = DATE_OR_TIMING.exec(segment.text);
    if (dateMatch?.[0] && !hasDeadline) {
      hasDeadline = true;
      addFinding(
        "Deadline",
        dateMatch[0],
        "confirmed",
        matchCitation(sourceText, segment, dateMatch[0]),
      );
    }

    const audienceMatch = AUDIENCE_LANGUAGE.exec(segment.text);
    if (!hasAudience && audienceMatch?.[0] && audienceMatch.index !== undefined) {
      hasAudience = true;
      addFinding(
        "Target audience",
        audienceMatch[0],
        "unclear",
        citationAroundMatch(
          sourceText,
          segment,
          audienceMatch.index,
          audienceMatch[0].length,
        ),
      );
      addQuestion("Who specifically is the primary audience for this project?", 2);
    }

    for (const match of segment.text.matchAll(PAGE_COUNT)) {
      const item = match[0];
      const key = item.toLocaleLowerCase();
      if (explicitScopeItems.has(key)) continue;
      explicitScopeItems.add(key);
      hasExplicitScope = true;
      addFinding(
        "Pages and features",
        item,
        "confirmed",
        citationAroundMatch(
          sourceText,
          segment,
          match.index ?? 0,
          item.length,
        ),
      );
    }
    PAGE_COUNT.lastIndex = 0;

    const pageListMatch = /\b(?:include|including)\s+(.+?)\s+pages?\b/i.exec(
      segment.text,
    );
    if (pageListMatch?.[1] && pageListMatch.index !== undefined) {
      const listStart =
        pageListMatch.index + pageListMatch[0].indexOf(pageListMatch[1]);
      for (const candidate of pageListMatch[1].split(
        /(?:,\s*)?\band\b\s+|,\s*|&/i,
      )) {
        const item = candidate.trim();
        if (!item || !/^[A-Z][A-Za-z0-9'& -]*$/.test(item)) continue;
        const localStart = segment.text.indexOf(item, listStart);
        if (localStart < 0) continue;
        const key = item.toLocaleLowerCase();
        if (explicitScopeItems.has(key)) continue;
        explicitScopeItems.add(key);
        hasExplicitScope = true;
        addFinding(
          "Pages and features",
          item,
          "confirmed",
          citationAroundMatch(sourceText, segment, localStart, item.length),
        );
      }
    }

    for (const match of segment.text.matchAll(FEATURE)) {
      const item = match[0];
      const key = item.toLocaleLowerCase();
      if (explicitScopeItems.has(key)) continue;
      explicitScopeItems.add(key);
      hasExplicitScope = true;
      addFinding(
        "Pages and features",
        item,
        "confirmed",
        citationAroundMatch(
          sourceText,
          segment,
          match.index ?? 0,
          item.length,
        ),
      );
    }
    FEATURE.lastIndex = 0;

    const vagueScopeMatch = VAGUE_SCOPE.exec(segment.text);
    if (vagueScopeMatch?.[0] && !explicitScopeItems.has("vague-scope")) {
      explicitScopeItems.add("vague-scope");
      addFinding(
        "Pages and features",
        vagueScopeMatch[0],
        "unclear",
        citationAroundMatch(
          sourceText,
          segment,
          vagueScopeMatch.index ?? 0,
          vagueScopeMatch[0].length,
        ),
      );
      addQuestion("Which exact pages or features should be included?", 1);
    }

    const materialsMatch = MATERIALS_OWNER.exec(segment.text);
    if (
      !hasContentOwner &&
      materialsMatch?.[0] &&
      materialsMatch.index !== undefined
    ) {
      hasContentOwner = true;
      addFinding(
        "Content ownership",
        materialsMatch[0],
        "confirmed",
        citationAroundMatch(
          sourceText,
          segment,
          materialsMatch.index,
          materialsMatch[0].length,
        ),
      );
    }

    for (const match of segment.text.matchAll(VAGUE_TERMS)) {
      const term = match[0];
      const normalizedTerm = term.toLocaleLowerCase();
      if (vagueTerms.has(normalizedTerm)) continue;
      vagueTerms.add(normalizedTerm);
      const start = segment.start + (match.index ?? 0);
      const citation = citationFor(sourceText, start, start + term.length);
      addFinding("Needs clarification", term, "unclear", citation);
      if (
        !impreciseTiming &&
        /\b(?:quickly|fast|soon|asap)\b/i.test(term)
      ) {
        impreciseTiming = { segment, term };
      } else if (!/\b(?:quickly|fast|soon|asap)\b/i.test(term)) {
        addQuestion(`What do you mean by “${term}” in this request?`, 2);
      }
    }
  }

  if (!hasExplicitScope && !explicitScopeItems.has("vague-scope")) {
    addFinding("Pages and features", "Specific pages and features are not provided.", "missing", null);
    addQuestion("Which pages and features should the deliverable include?", 1);
  }

  if (impreciseTiming) {
    addFinding(
      "Deadline",
      impreciseTiming.term,
      "unclear",
      matchCitation(sourceText, impreciseTiming.segment, impreciseTiming.term),
    );
    addQuestion(
      `What exact delivery date should “${impreciseTiming.term}” mean?`,
      1,
    );
  } else if (!hasDeadline) {
    addFinding("Deadline", "No specific delivery date is provided.", "missing", null);
    addQuestion("What is the target delivery date?", 1);
  }

  if (!hasAudience) {
    addFinding("Target audience", "No target audience is specified.", "missing", null);
    addQuestion("Who is the primary audience for this project?", 2);
  }

  if (!hasContentOwner) {
    addFinding("Content ownership", "Responsibility for providing content is not specified.", "missing", null);
    addQuestion("Who will provide the copy, images, and other content?", 2);
  }

  questions.sort((left, right) => left.priority - right.priority);
  return { findings, questions: questions.slice(0, 10) };
}
