import { describe, expect, it } from "vitest";
import { analyzeDeterministically } from "./deterministic";
import { canonicalizeRequirement, deduplicateFindings } from "./normalize";
import { validateAnalysisOutput } from "./validation";

function analyzeAndValidate(sourceText: string) {
  const result = analyzeDeterministically(sourceText);
  const checked = validateAnalysisOutput(result, sourceText);
  expect(checked.valid).toBe(true);
  if (!checked.valid) throw new Error(checked.message);
  expect(checked.warnings).toEqual([]);
  for (const finding of checked.value.findings) {
    if (finding.status === "missing") {
      expect(finding.citations).toEqual([]);
    }
    for (const citation of finding.citations) {
      expect(sourceText.slice(citation.start, citation.end)).toBe(citation.quote);
    }
  }
  const qLower = checked.value.questions.map((q) => q.text.toLocaleLowerCase());
  expect(new Set(qLower).size).toBe(qLower.length);
  return checked.value;
}

describe("generalization to unseen industries and wording", () => {
  it("extracts requirements from a maritime port scheduling request (unseen industry)", () => {
    const request =
      "We need a web-based port scheduling platform built for harbor pilots and freight forwarders. Core features include berth allocation, vessel manifest uploads, and tidal delay alerts. Budget is €45,000 and MVP launch within 16 weeks.";

    const result = analyzeAndValidate(request);

    expect(
      result.findings.some(
        (f) => f.category === "Target audience" && f.status === "confirmed" && /harbor pilots/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Budget" && f.status === "confirmed" && /€45,000/.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          (f.category === "Deadline" || f.category === "MVP launch deadline" || f.category === "Development duration") &&
          f.status === "confirmed" &&
          /16 weeks/i.test(f.content),
      ),
    ).toBe(true);
    // Syntactic clause extraction must capture unseen domain capabilities.
    expect(
      result.findings.some(
        (f) => f.category === "Functional requirements" && /berth allocation/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Functional requirements" && /vessel manifest/i.test(f.content),
      ),
    ).toBe(true);

    const missingCats = result.findings.filter((f) => f.status === "missing").map((f) => f.category);
    expect(missingCats).not.toContain("Budget");
    expect(missingCats).not.toContain("Deadline");
    expect(missingCats).not.toContain("Target audience");
    expect(missingCats).not.toContain("Pages and features");
    expect(missingCats).not.toContain("Content ownership");
  });

  it("extracts requirements from an unstructured archaeological archive paragraph (unseen industry)", () => {
    const request =
      "Our research foundation is replacing spreadsheets scattered across field sites with a searchable digital archive designed for field archaeologists and museum curators to log excavation artifacts, radiocarbon dating notes, and high-resolution site imagery. We can allocate £28,000 and need it live by September 2027. We would preferably use PostgreSQL if feasible, and our team will supply all existing artifact records.";

    const result = analyzeAndValidate(request);

    expect(
      result.findings.some((f) => f.category === "Business problem" && f.status === "confirmed"),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Target audience" && f.status === "confirmed" && /field archaeologists/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Budget" && f.status === "confirmed" && /£28,000/.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Deadline" && f.status === "confirmed" && /September 2027/i.test(f.content)),
    ).toBe(true);
    // Round 3: explicit technology preferences ("preferably use PostgreSQL") stay CONFIRMED.
    expect(
      result.findings.some(
        (f) => f.category === "Technology preferences" && /postgresql/i.test(f.content) && f.status === "confirmed",
      ),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Content ownership" && f.status === "confirmed"),
    ).toBe(true);
  });

  it("extracts international currencies, quantities, percentages, and contradictions from solar telemetry", () => {
    const request =
      "Create a telemetry system for municipal energy engineers monitoring 500+ sensors across 24 sites with 99.95% uptime and sub-200ms latency. Budget is SGD 40,000. Wait, finance approved SGD 95,000 instead. Timeline: between 8 and 12 weeks.";

    const result = analyzeAndValidate(request);

    expect(
      result.findings.some(
        (f) => f.category === "Scale and metrics" && /500\+\s*sensors/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Scale and metrics" && /99\.95%\s*uptime/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Budget" && f.status === "unclear" && /conflicting/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Target audience" && f.status === "confirmed" && /municipal energy engineers/i.test(f.content),
      ),
    ).toBe(true);
  });

  it("handles tentative commitments and soft preferences across a nonprofit logistics brief", () => {
    const request =
      "Build a coordination tool aimed at disaster-relief coordinators and local volunteers. Budget: roughly CAD 30,000. Timeline: maybe around 8 weeks. Ideally Docker hosted on GCP, and nice to have offline support.";

    const result = analyzeAndValidate(request);

    // Round 3: explicit approximate budget ("roughly CAD 30,000") is CONFIRMED;
    // tentative timeline ("maybe around 8 weeks") remains UNCLEAR.
    expect(result.findings.find((f) => f.category === "Budget")?.status).toBe("confirmed");
    expect(
      result.findings.find(
        (f) => f.category === "Deadline" || f.category === "Development duration",
      )?.status,
    ).toBe("unclear");
    expect(
      result.findings.some(
        (f) => f.category === "Target audience" && f.status === "confirmed" && /disaster-relief coordinators/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings
        .filter((f) => f.category === "Deployment and hosting")
        .every((f) => f.status === "unclear"),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) => f.category === "Non-functional requirements" && /offline support/i.test(f.content) && f.status === "unclear",
      ),
    ).toBe(true);
  });

  it("triggers compliance and payment questions dynamically from financial data signals", () => {
    const request =
      "Build an automated invoice auditing platform for corporate finance teams handling payroll records and tax filings. Budget is AUD 55,000. Delivery in 3 months.";

    const result = analyzeAndValidate(request);

    expect(
      result.findings.some((f) => f.category === "Security and compliance" && f.status === "missing"),
    ).toBe(true);
    expect(
      result.questions.some((q) => q.priority === 1 && /data protection|regulatory compliance/i.test(q.text)),
    ).toBe(true);
    expect(
      result.questions.some((q) => /primary audience|delivery date|target budget/i.test(q.text)),
    ).toBe(false);
  });

  it("extracts educational platform details and asks about mobile platform choices when unspecified", () => {
    const request =
      "Develop a mobile application for high school instructors and students. Features include adaptive assessments, automated grading, and progress reports. Budget is JPY 3,500,000. Launch by October 2027.";

    const result = analyzeAndValidate(request);

    expect(
      result.findings.some((f) => f.category === "Budget" && f.status === "confirmed" && /JPY 3,500,000/.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Deadline" && f.status === "confirmed" && /October 2027/i.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Target audience" && f.status === "confirmed"),
    ).toBe(true);
    expect(
      result.questions.some((q) => /ios|android/i.test(q.text)),
    ).toBe(true);
  });

  it("distinguishes mandatory requirements from preferences using modality", () => {
    const mandatory = "Build a platform for retail managers. Must use PostgreSQL. Budget: $20,000. Timeline: 8 weeks.";
    const preferred = "Build a platform for retail managers. Preferably PostgreSQL. Budget: roughly $20,000. Timeline: around 8 weeks.";

    const mandatoryResult = analyzeAndValidate(mandatory);
    const preferredResult = analyzeAndValidate(preferred);

    expect(
      mandatoryResult.findings.find((f) => f.category === "Technology preferences")?.status,
    ).toBe("confirmed");
    expect(mandatoryResult.findings.find((f) => f.category === "Budget")?.status).toBe("confirmed");
    expect(
      mandatoryResult.findings.find(
        (f) => f.category === "Deadline" || f.category === "Development duration",
      )?.status,
    ).toBe("confirmed");

    // Round 3: explicit technology preferences ("Preferably PostgreSQL") and
    // approximate budgets ("roughly $20,000") are CONFIRMED; approximate timeline stays UNCLEAR.
    expect(
      preferredResult.findings.find((f) => f.category === "Technology preferences")?.status,
    ).toBe("confirmed");
    expect(preferredResult.findings.find((f) => f.category === "Budget")?.status).toBe("confirmed");
    expect(
      preferredResult.findings.find(
        (f) => f.category === "Deadline" || f.category === "Development duration",
      )?.status,
    ).toBe("unclear");
  });

  it("semantically deduplicates repeated, plural, and subsumed findings while keeping citations", () => {
    expect(canonicalizeRequirement("Dashboards")).toBe(canonicalizeRequirement("dashboard"));
    expect(canonicalizeRequirement("sign-up")).toBe(canonicalizeRequirement("sign up"));

    const merged = deduplicateFindings([
      {
        category: "Pages and features",
        content: "booking",
        status: "confirmed",
        citations: [{ quote: "booking", start: 0, end: 7 }],
      },
      {
        category: "Pages and features",
        content: "appointment booking",
        status: "confirmed",
        citations: [{ quote: "appointment booking", start: 10, end: 29 }],
      },
      {
        category: "Pages and features",
        content: "dashboards",
        status: "confirmed",
        citations: [{ quote: "dashboards", start: 31, end: 41 }],
      },
      {
        category: "Pages and features",
        content: "dashboard",
        status: "confirmed",
        citations: [{ quote: "dashboard", start: 43, end: 52 }],
      },
      {
        category: "Pages and features",
        content: "notifications",
        status: "confirmed",
        citations: [{ quote: "notifications", start: 54, end: 67 }],
      },
    ]);

    expect(merged).toHaveLength(3);
    expect(merged.map((f) => f.content)).toEqual([
      "appointment booking",
      "dashboards",
      "notifications",
    ]);
    // Preserves citations from both merged entries.
    expect(merged[0].citations).toHaveLength(2);
    expect(merged[1].citations).toHaveLength(2);
  });
});
