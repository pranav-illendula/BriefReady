import { splitClauseList } from "./normalize";
import type { AnalysisFinding, AnalysisResult, FindingStatus, SourceCitation } from "./types";

export type RequirementGroup = {
  title: string;
  category: string;
  summary: string;
  status: FindingStatus;
  subRequirements: string[];
  citations: SourceCitation[];
};

const CONSOLIDATABLE_CATEGORIES = new Set([
  "functional requirements",
  "pages and features",
  "technology preferences",
  "deliverables",
  "user roles",
  "integrations",
  "security and compliance",
  "non-functional requirements",
  "design and ui/ux",
  "deployment and hosting",
]);

function isCapitalizedPageName(finding: AnalysisFinding): boolean {
  return (
    finding.category.toLocaleLowerCase() === "pages and features" &&
    /^[A-Z][A-Za-z0-9'& -]*$/.test(finding.content) &&
    finding.content.split(/\s+/).length <= 2
  );
}

function citationsOverlap(a: SourceCitation, b: SourceCitation): boolean {
  return a.start < b.end && b.start < a.end;
}

function spanMatchesFinding(outer: AnalysisFinding, inner: AnalysisFinding): boolean {
  const outerLower = outer.content.toLocaleLowerCase();
  const innerLower = inner.content.toLocaleLowerCase();
  if (outerLower.includes(innerLower)) {
    return outer.citations.some((oc) =>
      inner.citations.some((ic) => citationsOverlap(oc, ic)),
    );
  }
  return false;
}

function extractMinimalCoveringSpan(
  sourceText: string,
  items: AnalysisFinding[],
): { content: string; citation: SourceCitation } | null {
  const spans: { start: number; end: number }[] = [];
  for (const item of items) {
    const cit = item.citations[0];
    if (!cit) continue;
    const localIdx = cit.quote
      .toLocaleLowerCase()
      .indexOf(item.content.toLocaleLowerCase());
    if (localIdx >= 0) {
      spans.push({
        start: cit.start + localIdx,
        end: cit.start + localIdx + item.content.length,
      });
    } else {
      spans.push({ start: cit.start, end: cit.end });
    }
  }
  if (spans.length === 0) return null;

  const minStart = Math.min(...spans.map((s) => s.start));
  const maxEnd = Math.max(...spans.map((s) => s.end));
  if (maxEnd <= minStart || maxEnd - minStart > 460) return null;

  const content = sourceText.slice(minStart, maxEnd).replace(/[.,;:\s]+$/, "").trim();
  const end = minStart + content.length;
  if (!content || end <= minStart) return null;

  return {
    content,
    citation: { quote: sourceText.slice(minStart, end), start: minStart, end },
  };
}

/**
 * Eliminates fragmented, overlapping, and duplicate top-level confirmed details
 * while preserving EVERY underlying requirement verbatim inside its covering
 * source span — guaranteeing 100% compatibility with strict literal-claim validation.
 */
export function consolidateFindings(
  findings: AnalysisFinding[],
  sourceText: string,
): AnalysisFinding[] {
  const working = [...findings];

  // 1. Drop redundant Project overview when it adds almost nothing beyond Deliverable.
  const deliverable = working.find(
    (f) => f.category === "Deliverable" && f.status === "confirmed",
  );
  const filteredOverview = working.filter((finding) => {
    if (finding.category !== "Project overview" || !deliverable) return true;
    const stripped = finding.content
      .toLocaleLowerCase()
      .replace(
        /\b(?:we|our\s+team|i|want|need|would\s+like|are\s+looking|looking|to|build|create|develop|launch|design|implement|project|goal|is|a|an|the|multi[- ]?vendor|new)\b/g,
        " ",
      )
      .replace(deliverable.content.toLocaleLowerCase(), " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 2);
    return stripped.length >= 3;
  });

  // 2. Remove Post-launch support / Maintenance period duplicates when Maintenance and support
  //    already covers the exact same overlapping source span.
  const maintenanceSpans = filteredOverview.filter(
    (f) => f.category === "Maintenance and support" && f.status === "confirmed",
  );
  const dedupedSupport = filteredOverview.filter((finding) => {
    if (
      finding.category === "Post-launch support" ||
      finding.category === "Maintenance period"
    ) {
      const coveredByMaintenance = maintenanceSpans.some((m) =>
        m.citations.some((mc) =>
          finding.citations.some((fc) => citationsOverlap(mc, fc)),
        ),
      );
      if (coveredByMaintenance) return false;
    }
    return true;
  });

  // 3. Remove individual "Pages and features" hits that are ALREADY covered verbatim
  //    by a "Functional requirements" finding with an overlapping source citation.
  //    (Eliminates exact double-counting of clause-extracted features!)
  const functionalConfirmed = dedupedSupport.filter(
    (f) => f.category === "Functional requirements" && f.status === "confirmed",
  );
  const noCrossCategoryDupes = dedupedSupport.filter((finding) => {
    if (
      finding.category === "Pages and features" &&
      finding.status === "confirmed" &&
      !isCapitalizedPageName(finding)
    ) {
      if (functionalConfirmed.some((fn) => spanMatchesFinding(fn, finding))) {
        return false;
      }
    }
    return true;
  });

  // 4. Consolidate multiple confirmed items from the same category that sit close
  //    together in the same source sentence (<= 460 chars span) into ONE primary
  //    verbatim finding — keeping distinct capitalized page lists separate!
  const result: AnalysisFinding[] = [];
  const groupedIndices = new Set<number>();

  for (let i = 0; i < noCrossCategoryDupes.length; i += 1) {
    if (groupedIndices.has(i)) continue;
    const seed = noCrossCategoryDupes[i];
    const catKey = seed.category.toLocaleLowerCase();

    if (
      seed.status !== "confirmed" ||
      !CONSOLIDATABLE_CATEGORIES.has(catKey) ||
      isCapitalizedPageName(seed) ||
      seed.citations.length === 0
    ) {
      result.push(seed);
      continue;
    }

    // Collect sibling confirmed items from the same category within the same local span.
    const cluster: { index: number; finding: AnalysisFinding }[] = [
      { index: i, finding: seed },
    ];
    for (let j = i + 1; j < noCrossCategoryDupes.length; j += 1) {
      if (groupedIndices.has(j)) continue;
      const other = noCrossCategoryDupes[j];
      if (
        other.category !== seed.category ||
        other.status !== "confirmed" ||
        isCapitalizedPageName(other) ||
        other.citations.length === 0
      ) {
        continue;
      }
      // Only merge if their source spans sit in the same local region without crossing paragraphs.
      const seedCit = seed.citations[0];
      const otherCit = other.citations[0];
      const minStart = Math.min(seedCit.start, otherCit.start);
      const maxEnd = Math.max(seedCit.end, otherCit.end);
      if (maxEnd - minStart > 460) continue;
      const between = sourceText.slice(minStart, maxEnd);
      if (/\n\s*\n/.test(between)) continue;
      // Avoid merging across unrelated sentences separated by punctuation.
      // Only allow merging across sentence boundaries for user roles or technology lists.
      if (
        catKey !== "user roles" &&
        catKey !== "technology preferences" &&
        /[.!?]\s/.test(between)
      ) {
        continue;
      }
      cluster.push({ index: j, finding: other });
    }

    if (cluster.length === 1) {
      result.push(seed);
      continue;
    }

    const covered = extractMinimalCoveringSpan(
      sourceText,
      cluster.map((c) => c.finding),
    );
    if (!covered) {
      result.push(seed);
      continue;
    }

    for (const member of cluster) {
      groupedIndices.add(member.index);
    }
    result.push({
      category: seed.category,
      content: covered.content,
      status: "confirmed",
      citations: [covered.citation],
    });
  }

  return result;
}

function deriveSubRequirements(content: string): string[] {
  const parts = splitClauseList(content)
    .map((p) => p.item.trim())
    .filter((item) => item.length >= 2);
  if (parts.length <= 1) return [];
  return parts;
}

/**
 * Backward-compatible hierarchical view over any AnalysisResult (deterministic,
 * Gemini Hosted AI, or Local WebGPU). Organizes primary requirements with their
 * sub-requirements and verified source citations without altering the API schema.
 */
export function buildRequirementHierarchy(result: AnalysisResult): RequirementGroup[] {
  return result.findings.map((finding) => {
    const subRequirements =
      finding.status === "missing" ? [] : deriveSubRequirements(finding.content);
    const title =
      subRequirements.length > 1
        ? `${finding.category} (${subRequirements.length} items)`
        : finding.category;
    return {
      title,
      category: finding.category,
      summary: finding.content,
      status: finding.status,
      subRequirements,
      citations: finding.citations,
    };
  });
}
