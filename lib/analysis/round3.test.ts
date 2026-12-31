import { describe, expect, it } from "vitest";
import { analyzeDeterministically } from "./deterministic";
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

describe("Round 3 semantic classification and validation", () => {
  it("classifies the e-commerce marketplace brief accurately without false conflicts, tech-as-audience, or duplicate tech statuses", () => {
    const request = `
We want to build a multi-vendor e-commerce marketplace.
Budget: Approximately ₹12–15 lakh.
Timeline: Four months for development, followed by three months of post-launch support.
Preferred stack: Next.js for the frontend, Node.js for the backend, and PostgreSQL for the database, though we are open to alternatives.
Features include customer registration, seller accounts, product listings, search and filtering, shopping cart, wishlist, checkout, online payments, order tracking, reviews and ratings, seller inventory management, seller order management, administrator user management, seller management, transaction management, and dispute management.
Initial target of approximately 100 sellers.
`.trim();

    const result = analyzeAndValidate(request);

    // 1. Approximate explicit budget is CONFIRMED (not UNCLEAR) and no budget question is asked.
    const budget = result.findings.find((f) => f.category === "Budget");
    expect(budget?.status).toBe("confirmed");
    expect(budget?.content).toContain("₹12–15 lakh");
    expect(result.questions.some((q) => /budget/i.test(q.text))).toBe(false);

    // 2. Development duration vs post-launch support are separated with NO false contradiction.
    expect(
      result.findings.some(
        (f) => f.category === "Development duration" && f.status === "confirmed" && /four months/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          (f.category === "Maintenance and support" || f.category === "Post-launch support") &&
          f.status === "confirmed" &&
          /three months/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some((f) => /conflicting timeline/i.test(f.content)),
    ).toBe(false);

    // 3. Target audience must NEVER pick up adjacent tech layers like "the frontend, Node".
    const audienceFindings = result.findings.filter(
      (f) => f.category === "Target audience" || f.category === "User roles",
    );
    expect(
      audienceFindings.some((f) => /frontend|backend|node|next\.?js|postgres/i.test(f.content)),
    ).toBe(false);

    // 4. Tech preferences stay CONFIRMED (no duplicate of the same tech in UNCLEAR);
    // openness to alternatives is captured separately as UNCLEAR; no redundant stack question.
    const techFindings = result.findings.filter((f) => f.category === "Technology preferences");
    expect(techFindings.some((f) => f.status === "confirmed" && /next\.?js/i.test(f.content))).toBe(true);
    expect(techFindings.some((f) => f.status === "confirmed" && /node\.?js/i.test(f.content))).toBe(true);
    expect(techFindings.some((f) => f.status === "confirmed" && /postgresql/i.test(f.content))).toBe(true);
    expect(
      techFindings.some((f) => f.status === "unclear" && /open to alternatives/i.test(f.content)),
    ).toBe(true);
    expect(
      techFindings.some((f) => f.status === "unclear" && /^next\.?js$/i.test(f.content)),
    ).toBe(false);
    expect(
      result.questions.some((q) => /required technologies|preferred stack/i.test(q.text)),
    ).toBe(false);

    // 5. All key features and business scale constraint extracted.
    const allScopeText = result.findings
      .filter((f) => f.category === "Pages and features" || f.category === "Functional requirements")
      .map((f) => f.content.toLocaleLowerCase())
      .join(" | ");
    for (const expected of [
      "customer registration",
      "seller accounts",
      "product listings",
      "search and filtering",
      "shopping cart",
      "wishlist",
      "checkout",
      "online payments",
      "order tracking",
      "reviews and ratings",
      "inventory management",
      "order management",
      "user management",
      "seller management",
      "transaction management",
      "dispute management",
    ]) {
      expect(allScopeText, `expected feature "${expected}"`).toContain(expected);
    }

    expect(
      result.findings.some(
        (f) => f.category === "Scale and metrics" && f.status === "confirmed" && /100\s*sellers/i.test(f.content),
      ),
    ).toBe(true);

    // 6. Genuinely unresolved questions (shipping/tax, hosting) remain.
    expect(result.questions.some((q) => /shipping|tax|fulfillment/i.test(q.text))).toBe(true);
    expect(result.questions.some((q) => /cloud provider|hosting/i.test(q.text))).toBe(true);
  });

  it("reduces priority of missing budget (P3) and missing timeline (P2), keeps contradictions P1, and detects ₹/$/weeks/days", () => {
    const missingBoth = "Build a fleet management platform for logistics operators to track deliveries.";
    const missingResult = analyzeAndValidate(missingBoth);
    const budgetQ = missingResult.questions.find((q) => /budget/i.test(q.text));
    const timelineQ = missingResult.questions.find((q) => /delivery date|timeline/i.test(q.text));
    expect(budgetQ?.priority).toBe(3);
    expect(timelineQ?.priority).toBe(2);

    const rupeeDays = "Build a restaurant reservation platform for diners. Budget: ₹75,000. Launch within 21 days.";
    const rupeeResult = analyzeAndValidate(rupeeDays);
    expect(rupeeResult.findings.find((f) => f.category === "Budget")?.status).toBe("confirmed");
    expect(
      rupeeResult.findings.some(
        (f) => (f.category === "Development duration" || f.category === "Deadline") && /21 days/i.test(f.content),
      ),
    ).toBe(true);

    const dollarWeeks = "Build an AI-powered SaaS platform for analysts. Budget: $12,500. Ready in 6 weeks.";
    const dollarResult = analyzeAndValidate(dollarWeeks);
    expect(dollarResult.findings.find((f) => f.category === "Budget")?.status).toBe("confirmed");
    expect(
      dollarResult.findings.some(
        (f) => (f.category === "Development duration" || f.category === "Deadline") && /6 weeks/i.test(f.content),
      ),
    ).toBe(true);
  });

  it("does not count post-launch support or contract duration as a delivery timeline", () => {
    const request =
      "Build a custom platform for warehouse managers with barcode tracking and reports. Budget is $40,000. Includes 6 months of post-launch support under a 12 month contract duration.";
    const result = analyzeAndValidate(request);

    expect(
      result.findings.some(
        (f) =>
          (f.category === "Maintenance and support" || f.category === "Post-launch support") &&
          /6 months/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Contract duration" && /12 month/i.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Deadline" && f.status === "missing"),
    ).toBe(true);
    expect(
      result.findings.some((f) => /conflicting timeline/i.test(f.content)),
    ).toBe(false);
  });

  it("keeps genuinely uncertain budgets UNCLEAR while confirming explicit approximate amounts", () => {
    const uncertain = "Build a platform for educators. Budget is TBD and pending approval.";
    const uncertainResult = analyzeAndValidate(uncertain);
    expect(uncertainResult.findings.some((f) => f.category === "Budget" && f.status === "missing")).toBe(false);
    expect(uncertainResult.questions.some((q) => /budget/i.test(q.text) && q.priority === 3)).toBe(true);

    const approx = "Build a platform for educators. Budget is approximately $25,000.";
    const approxResult = analyzeAndValidate(approx);
    expect(approxResult.findings.find((f) => f.category === "Budget")?.status).toBe("confirmed");
    expect(approxResult.questions.some((q) => /budget/i.test(q.text))).toBe(false);
  });

  it("passes regression checks across diverse project categories", () => {
    const requests = [
      "Healthcare appointment booking app for clinics and patients with scheduling and notifications. Budget: ₹6 lakh. MVP within 10 weeks.",
      "AI-powered SaaS workspace for product teams with analytics, SSO, and PostgreSQL. Budget: $50,000. Launch by August 2027.",
      "Educational mobile application for high school students and teachers with quizzes, grading, and progress tracking. Budget: $22,000. Timeline: 14 weeks.",
      "Five-page business website for an architecture studio. Include Home, Projects, About, Journal, and Contact pages. I will supply the copy and photos. Budget: $4,500. Due May 15, 2027.",
      "Fleet management platform for regional transport operators with live GPS tracking, maintenance alerts, and driver schedules. Budget: €35,000. Development duration: 16 weeks with 2 months of post-launch support.",
      "Restaurant reservation platform for independent bistros and diners with table booking, cancellation, and SMS reminders. Budget: £18,000. Launch in 45 days.",
    ];

    for (const req of requests) {
      const result = analyzeAndValidate(req);
      expect(result.findings.some((f) => f.category === "Budget" && f.status === "confirmed")).toBe(true);
      expect(
        result.findings.some(
          (f) => f.category === "Target audience" && !/frontend|backend|node|postgres/i.test(f.content),
        ),
      ).toBe(true);
    }
  });
});
