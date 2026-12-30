import type { UnchangedTextSegment } from "../pii/hosted-redaction";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findCitationRange(
  text: string,
  quote: string,
  proposedStart: number,
  proposedEnd: number,
): { start: number; end: number } | null {
  if (
    proposedStart >= 0 &&
    proposedEnd > proposedStart &&
    proposedEnd <= text.length &&
    text.slice(proposedStart, proposedEnd) === quote
  ) {
    return { start: proposedStart, end: proposedEnd };
  }
  const first = text.indexOf(quote);
  if (first < 0 || text.indexOf(quote, first + 1) >= 0) return null;
  return { start: first, end: first + quote.length };
}

export function remapProviderCitations(
  output: unknown,
  providerText: string,
  unchangedSegments: UnchangedTextSegment[],
): unknown {
  if (!isRecord(output) || !Array.isArray(output.findings)) return output;

  return {
    ...output,
    findings: output.findings.map((finding) => {
      if (!isRecord(finding) || !Array.isArray(finding.citations)) return finding;
      return {
        ...finding,
        citations: finding.citations.map((citation) => {
          if (
            !isRecord(citation) ||
            typeof citation.quote !== "string" ||
            !Number.isInteger(citation.start) ||
            !Number.isInteger(citation.end)
          ) {
            return citation;
          }
          const range = findCitationRange(
            providerText,
            citation.quote,
            citation.start as number,
            citation.end as number,
          );
          const segment = range && unchangedSegments.find(
            (candidate) =>
              range.start >= candidate.transformedStart &&
              range.end <= candidate.transformedEnd,
          );
          if (!range || !segment) {
            return { ...citation, start: -1, end: 0 };
          }
          const start = segment.sourceStart + range.start - segment.transformedStart;
          const end = start + citation.quote.length;
          return { ...citation, start, end };
        }),
      };
    }),
  };
}

export function identityTextSegment(length: number): UnchangedTextSegment[] {
  return [
    {
      transformedStart: 0,
      transformedEnd: length,
      sourceStart: 0,
      sourceEnd: length,
    },
  ];
}
