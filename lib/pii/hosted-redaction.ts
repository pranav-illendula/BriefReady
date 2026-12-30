import nlp from "compromise";

export type HostedPiiKind =
  | "email"
  | "phone"
  | "address"
  | "ip_address"
  | "person"
  | "organization"
  | "place";

export type RecognizedEntity = {
  text: string;
  kind: HostedPiiKind;
};

export type HostedRedactionResult =
  | {
      status: "redacted";
      text: string;
      redactionCounts: Partial<Record<HostedPiiKind, number>>;
      disclosure: "best-effort";
      unchangedSegments: UnchangedTextSegment[];
    }
  | {
      status: "scanner-unavailable";
      requiresAdditionalConsent: true;
    };

type Span = {
  start: number;
  end: number;
  kind: HostedPiiKind;
};

export type UnchangedTextSegment = {
  transformedStart: number;
  transformedEnd: number;
  sourceStart: number;
  sourceEnd: number;
};

export type NamedEntityRecognizer = (text: string) => RecognizedEntity[];

function recognizeNamedEntities(text: string): RecognizedEntity[] {
  const document = nlp(text);
  return [
    ...document.people().out("array").map((value) => ({ text: value, kind: "person" as const })),
    ...document.organizations()
      .out("array")
      .map((value) => ({ text: value, kind: "organization" as const })),
    ...document.places().out("array").map((value) => ({ text: value, kind: "place" as const })),
  ];
}

function isWordCharacter(value: string | undefined): boolean {
  return value !== undefined && /[\p{L}\p{N}_]/u.test(value);
}

function addPatternSpans(text: string, pattern: RegExp, kind: HostedPiiKind): Span[] {
  const spans: Span[] = [];
  for (const match of text.matchAll(pattern)) {
    const value = match[0];
    const start = match.index ?? 0;
    if (value) spans.push({ start, end: start + value.length, kind });
  }
  return spans;
}

function findEntitySpans(
  text: string,
  entities: RecognizedEntity[],
): Span[] {
  const spans: Span[] = [];
  for (const entity of entities) {
    if (!entity.text.trim()) continue;
    const escaped = entity.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(escaped, "giu");
    for (const match of text.matchAll(expression)) {
      const start = match.index ?? 0;
      const end = start + entity.text.length;
      if (!isWordCharacter(text[start - 1]) && !isWordCharacter(text[end])) {
        spans.push({ start, end, kind: entity.kind });
      }
    }
  }
  return spans;
}

function redactSpans(text: string, spans: Span[]): HostedRedactionResult {
  const sorted = spans.sort(
    (left, right) => left.start - right.start || right.end - left.end,
  );
  const selected: Span[] = [];
  for (const span of sorted) {
    const previous = selected[selected.length - 1];
    if (!previous || span.start >= previous.end) selected.push(span);
  }

  const redactionCounts: Partial<Record<HostedPiiKind, number>> = {};
  const chunks: string[] = [];
  const unchangedSegments: UnchangedTextSegment[] = [];
  let sourceCursor = 0;
  let transformedCursor = 0;
  for (const span of selected) {
    if (span.start > sourceCursor) {
      const unchanged = text.slice(sourceCursor, span.start);
      chunks.push(unchanged);
      unchangedSegments.push({
        transformedStart: transformedCursor,
        transformedEnd: transformedCursor + unchanged.length,
        sourceStart: sourceCursor,
        sourceEnd: span.start,
      });
      transformedCursor += unchanged.length;
    }
    redactionCounts[span.kind] = (redactionCounts[span.kind] ?? 0) + 1;
    const placeholder = `[REDACTED_${span.kind.toUpperCase()}]`;
    chunks.push(placeholder);
    transformedCursor += placeholder.length;
    sourceCursor = span.end;
  }
  if (sourceCursor < text.length) {
    const unchanged = text.slice(sourceCursor);
    chunks.push(unchanged);
    unchangedSegments.push({
      transformedStart: transformedCursor,
      transformedEnd: transformedCursor + unchanged.length,
      sourceStart: sourceCursor,
      sourceEnd: text.length,
    });
  }

  return {
    status: "redacted",
    text: chunks.join(""),
    redactionCounts,
    disclosure: "best-effort",
    unchangedSegments,
  };
}

export function redactHostedText(
  text: string,
  options: { recognizeEntities?: NamedEntityRecognizer } = {},
): HostedRedactionResult {
  try {
    const emailSpans = addPatternSpans(
      text,
      /\b[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+\b/gi,
      "email",
    );
    const addressSpans = addPatternSpans(
      text,
      /\b\d{1,6}\s+[A-Z0-9][\w.'-]*(?:\s+[A-Z0-9][\w.'-]*){0,4}\s+(?:Street|St|Road|Rd|Avenue|Ave|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way)\b/gi,
      "address",
    );
    const ipSpans = addPatternSpans(
      text,
      /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
      "ip_address",
    );
    const phoneSpans = addPatternSpans(
      text,
      /(?<![\w])\+?(?:\d[\d ().-]{5,}\d)(?![\w])/g,
      "phone",
    ).filter((span) => {
      const candidate = text.slice(span.start, span.end);
      const digits = candidate.replace(/\D/g, "");
      return (
        digits.length >= 7 &&
        digits.length <= 15 &&
        !/^\d{4}-\d{1,2}-\d{1,2}$/.test(candidate)
      );
    });
    const recognize = options.recognizeEntities ?? recognizeNamedEntities;
    const entitySpans = findEntitySpans(text, recognize(text));
    return redactSpans(text, [
      ...emailSpans,
      ...addressSpans,
      ...ipSpans,
      ...phoneSpans,
      ...entitySpans,
    ]);
  } catch {
    return { status: "scanner-unavailable", requiresAdditionalConsent: true };
  }
}
