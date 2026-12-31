import { describe, expect, it } from "vitest";
import { analyzeDeterministically } from "./deterministic";
import { buildRequirementHierarchy } from "./grouping";
import { validateAnalysisOutput } from "./validation";

function analyzeChecked(sourceText: string) {
  const result = analyzeDeterministically(sourceText);
  const checked = validateAnalysisOutput(result, sourceText);
  expect(checked.valid).toBe(true);
  if (!checked.valid) throw new Error(checked.message);
  expect(checked.warnings).toEqual([]);
  for (const finding of checked.value.findings) {
    if (finding.status === "missing") expect(finding.citations).toEqual([]);
    for (const citation of finding.citations) {
      expect(sourceText.slice(citation.start, citation.end)).toBe(citation.quote);
    }
  }
  return checked.value;
}

describe("semantic grouping and confirmed detail consolidation", () => {
  it("keeps e-commerce marketplace confirmed details concise while retaining 100% of features and evidence", () => {
    const request = `
We want to build a multi-vendor e-commerce marketplace.
Budget: Approximately ₹12–15 lakh.
Timeline: Four months for development, followed by three months of post-launch support.
Preferred stack: Next.js for the frontend, Node.js for the backend, and PostgreSQL for the database, though we are open to cloud hosting recommendations.
Features include customer registration, seller accounts, product listings, search and filtering, shopping cart, wishlist, checkout, online payments, order tracking, reviews and ratings, seller inventory management, seller order management, administrator user management, seller management, transaction management, and dispute management.
Initial target of approximately 100 sellers.
`.trim();

    const result = analyzeChecked(request);
    const confirmed = result.findings.filter((f) => f.status === "confirmed");

    // Drastically reduced from ~33 fragmented entries down to cohesive primary requirements!
    expect(confirmed.length).toBeLessThanOrEqual(12);

    // Every single required feature is still preserved verbatim inside the grouped output!
    const allConfirmedText = confirmed.map((f) => f.content.toLocaleLowerCase()).join(" | ");
    for (const feature of [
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
      "seller inventory management",
      "seller order management",
      "administrator user management",
      "seller management",
      "transaction management",
      "dispute management",
    ]) {
      expect(allConfirmedText, `missing feature: ${feature}`).toContain(feature);
    }

    // Technology stack consolidated into one primary confirmed entry.
    const confirmedTech = confirmed.filter((f) => f.category === "Technology preferences");
    expect(confirmedTech).toHaveLength(1);
    expect(confirmedTech[0].content).toMatch(/next\.?js/i);
    expect(confirmedTech[0].content).toMatch(/node\.?js/i);
    expect(confirmedTech[0].content).toMatch(/postgresql/i);

    // Conversational "open to cloud hosting recommendations" must NOT become a feature!
    expect(
      result.findings.some(
        (f) => f.category === "Pages and features" && /^recommendations$/i.test(f.content),
      ),
    ).toBe(false);

    // No duplicate Post-launch support + Maintenance and support for the exact same span.
    const supportEntries = confirmed.filter(
      (f) => f.category === "Post-launch support" || f.category === "Maintenance and support",
    );
    expect(supportEntries).toHaveLength(1);

    // Trivial "We want to build a multi-vendor e-commerce marketplace" overview not duplicated with Deliverable.
    expect(confirmed.filter((f) => f.category === "Project overview")).toHaveLength(0);

    // Hierarchy layer exposes sub-requirements cleanly without changing AnalysisResult schema.
    const hierarchy = buildRequirementHierarchy(result);
    const funcGroup = hierarchy.find((g) => g.category === "Functional requirements");
    expect(funcGroup).toBeDefined();
    expect(funcGroup!.subRequirements.length).toBeGreaterThanOrEqual(12);
    expect(funcGroup!.citations.length).toBeGreaterThan(0);
  });

  it("groups multi-domain requests concisely without losing distinct details", () => {
    const scenarios = [
      {
        name: "healthcare",
        request:
          "Web-based appointment booking platform for clinics and patients. Features include scheduling, cancellation, rescheduling, notifications, and dashboards. Tech: React, Next.js, Node.js, and PostgreSQL. Deliverables: UI/UX design, development, testing, deployment, and documentation. Budget: ₹5–8 lakh. MVP launch within 12 weeks.",
      },
      {
        name: "ai-saas",
        request:
          "Build an AI-powered document analysis SaaS platform for legal teams. Features include document upload, automated clause extraction, search, audit logs, and role-based access control. Tech: Python, FastAPI, React, and PostgreSQL. Budget: $45,000. Delivery within 16 weeks.",
      },
      {
        name: "education-mobile",
        request:
          "Develop an educational mobile application for students and teachers on iOS and Android. Features include course listings, quizzes, assessments, grading, progress reports, and push notifications. Budget: $28,000. Timeline: 14 weeks.",
      },
      {
        name: "fleet-management",
        request:
          "Create a fleet management platform for logistics operators. Features include live GPS tracking, route optimization, maintenance alerts, driver schedules, and reporting dashboards. Budget: €38,000. Development duration: 18 weeks with 3 months of post-launch support.",
      },
      {
        name: "business-website",
        request:
          "Build a five-page business website for an architectural studio. Include Home, Projects, About, Journal, and Contact pages with a contact form. I will supply the copy and photos. Budget: $5,000. Due June 15, 2027.",
      },
    ];

    for (const scenario of scenarios) {
      const result = analyzeChecked(scenario.request);
      const confirmed = result.findings.filter((f) => f.status === "confirmed");
      expect(confirmed.length, `${scenario.name} confirmed count`).toBeGreaterThanOrEqual(2);
      expect(confirmed.length, `${scenario.name} confirmed count`).toBeLessThanOrEqual(14);
      // No duplicate exact content inside the same category & status.
      const keys = confirmed.map((f) => `${f.category}::${f.content.toLocaleLowerCase()}`);
      expect(new Set(keys).size, `${scenario.name} duplicates`).toBe(keys.length);
    }
  });
});
