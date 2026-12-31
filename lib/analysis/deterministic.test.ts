import { describe, expect, it } from "vitest";
import { analyzeDeterministically } from "./deterministic";
import { detectProjectType } from "./project-type";
import { validateAnalysisOutput } from "./validation";

function assertValidAndWarningFree(sourceText: string) {
  const result = analyzeDeterministically(sourceText);
  const checked = validateAnalysisOutput(result, sourceText);
  expect(checked.valid).toBe(true);
  if (!checked.valid) throw new Error(checked.message);
  expect(checked.warnings).toEqual([]);
  for (const finding of checked.value.findings) {
    if (finding.status === "confirmed") {
      expect(finding.citations.length).toBeGreaterThan(0);
    }
    if (finding.status === "missing") {
      expect(finding.citations).toEqual([]);
    }
    for (const citation of finding.citations) {
      expect(sourceText.slice(citation.start, citation.end)).toBe(citation.quote);
    }
  }
  return checked.value;
}

describe("deterministic analysis engine improvements", () => {
  it("Test 1: accurately extracts the healthcare appointment booking platform request", () => {
    const request = `
Project goal: Web-based appointment booking platform for independent clinics and small healthcare practices.
Budget: ₹5–8 lakh.
Timeline: MVP launch within 12 weeks.
Target audience: Patients, independent clinics, doctors and healthcare practices.
Functional requirements: Appointment booking, cancellation, rescheduling, doctor availability, dashboards, authentication and notifications.
Technology preferences: React/Next.js, Python/Node.js and PostgreSQL.
Deliverables: UI/UX design, development, testing, deployment and documentation.
`.trim();

    expect(detectProjectType(request).primary).toBe("healthcare");
    const result = assertValidAndWarningFree(request);

    expect(
      result.findings.some(
        (f) => f.category === "Project overview" && f.status === "confirmed",
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          f.category === "Budget" &&
          f.status === "confirmed" &&
          f.content.includes("₹5–8 lakh"),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          (f.category === "Deadline" || f.category === "MVP launch deadline" || f.category === "Development duration") &&
          f.status === "confirmed" &&
          /12 weeks/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          f.category === "Target audience" &&
          f.status === "confirmed" &&
          /patients/i.test(f.content) &&
          /clinics/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          f.category === "Functional requirements" &&
          f.status === "confirmed" &&
          /cancellation/i.test(f.content) &&
          /rescheduling/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          f.category === "Technology preferences" &&
          f.status === "confirmed" &&
          /next\.?js/i.test(f.content) &&
          /postgresql/i.test(f.content),
      ),
    ).toBe(true);
    expect(
      result.findings.some(
        (f) =>
          f.category === "Deliverables" &&
          f.status === "confirmed" &&
          /ui\/ux design/i.test(f.content) &&
          /documentation/i.test(f.content),
      ),
    ).toBe(true);

    // No false missing fields for explicitly provided values or irrelevant website copy.
    const missingCategories = result.findings
      .filter((f) => f.status === "missing")
      .map((f) => f.category);
    expect(missingCategories).not.toContain("Deadline");
    expect(missingCategories).not.toContain("Target audience");
    expect(missingCategories).not.toContain("Budget");
    expect(missingCategories).not.toContain("Content ownership");

    // Healthcare compliance should be identified as missing since it wasn't specified.
    expect(missingCategories).toContain("Security and compliance");

    // Questions must be healthcare-relevant and never ask for already-provided audience/timeline/budget.
    const qTexts = result.questions.map((q) => q.text.toLocaleLowerCase());
    expect(qTexts.some((q) => /compliance|regulatory|data protection/.test(q))).toBe(true);
    expect(qTexts.some((q) => /pay.*online|payment/.test(q))).toBe(true);
    expect(qTexts.some((q) => /notification provider|sms/.test(q))).toBe(true);
    expect(qTexts.some((q) => /delivery date|target.*timeline/.test(q))).toBe(false);
    expect(qTexts.some((q) => /primary audience/.test(q))).toBe(false);
    expect(qTexts.some((q) => /target budget/.test(q))).toBe(false);
    expect(qTexts.some((q) => /copy, images/.test(q))).toBe(false);
  });

  it("Test 2: extracts e-commerce details and avoids duplicate questions", () => {
    const request =
      "We need an e-commerce store for eco-conscious shoppers with a product catalogue, shopping cart, checkout, order management, and inventory tracking integrated with Stripe payment gateway. Budget is $18,000 and launch is by Q2 2027.";

    expect(detectProjectType(request).primary).toBe("ecommerce");
    const result = assertValidAndWarningFree(request);

    expect(
      result.findings.some((f) => f.category === "Budget" && f.status === "confirmed" && f.content.includes("$18,000")),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Deadline" && f.status === "confirmed" && /Q2 2027/i.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Target audience" && f.status === "confirmed" && /shoppers/i.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Integrations" && f.status === "confirmed" && /stripe/i.test(f.content)),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.category === "Pages and features" && /product catalogue/i.test(f.content)),
    ).toBe(true);

    const missingCategories = result.findings.filter((f) => f.status === "missing").map((f) => f.category);
    expect(missingCategories).not.toContain("Budget");
    expect(missingCategories).not.toContain("Deadline");
    expect(missingCategories).not.toContain("Target audience");
    expect(missingCategories).not.toContain("Integrations");

    // Verify no duplicate questions.
    const normalizedQuestions = result.questions.map((q) => q.text.toLocaleLowerCase());
    expect(new Set(normalizedQuestions).size).toBe(normalizedQuestions.length);
    expect(normalizedQuestions.some((q) => /payment gateway/.test(q))).toBe(false);
    expect(normalizedQuestions.some((q) => /inventory tracking/.test(q))).toBe(false);
  });

  it("Test 3: handles AI/ML projects and marks dataset missing only when genuinely absent", () => {
    const withDataset =
      "Build a machine learning churn classification model for SaaS teams using Python and PyTorch. We already have a labeled dataset of 50k records in Parquet format. Target accuracy of 92% with real-time inference API deployed on AWS. Budget is $30,000 and delivery within 10 weeks.";

    expect(detectProjectType(withDataset).primary).toBe("ai-ml");
    const withResult = assertValidAndWarningFree(withDataset);
    expect(
      withResult.findings.some((f) => f.category === "Dataset" && f.status === "confirmed"),
    ).toBe(true);
    expect(
      withResult.findings.some((f) => f.category === "Model requirements" && f.status === "confirmed"),
    ).toBe(true);
    expect(
      withResult.findings.some((f) => f.category === "Inference requirements" && f.status === "confirmed"),
    ).toBe(true);
    expect(
      withResult.findings.some((f) => f.category === "Deployment and hosting" && /aws/i.test(f.content)),
    ).toBe(true);
    expect(
      withResult.findings.filter((f) => f.status === "missing").map((f) => f.category),
    ).not.toContain("Dataset");
    expect(
      withResult.questions.some((q) => /labeled dataset/i.test(q.text)),
    ).toBe(false);

    const withoutDataset =
      "Build a machine learning recommendation engine for our e-commerce customers deployed on GCP. Budget is $25,000.";
    const withoutResult = assertValidAndWarningFree(withoutDataset);
    expect(
      withoutResult.findings.some((f) => f.category === "Dataset" && f.status === "missing"),
    ).toBe(true);
    expect(
      withoutResult.questions.some((q) => q.priority === 1 && /dataset/i.test(q.text)),
    ).toBe(true);
  });

  it("Test 4: flags genuinely missing fields on incomplete requests", () => {
    const request = "Build a custom internal tool to streamline operations.";
    const result = assertValidAndWarningFree(request);

    const missingCategories = result.findings
      .filter((f) => f.status === "missing")
      .map((f) => f.category);
    expect(missingCategories).toContain("Budget");
    expect(missingCategories).toContain("Deadline");
    expect(missingCategories).toContain("Target audience");
    expect(missingCategories).toContain("Pages and features");
    expect(result.questions.length).toBeGreaterThanOrEqual(3);
    expect(result.questions[0].priority).toBe(1);
  });

  it("Test 5: classifies approximate budget, tentative timeline, and unclear tech as UNCLEAR", () => {
    const request =
      "Build a SaaS analytics platform for startups. Budget: roughly $20,000. Timeline: tentatively around 10 weeks. Technology preferences: open to suggestions, not decided yet.";

    const result = assertValidAndWarningFree(request);

    // Round 3: explicit approximate budget ("roughly $20,000") is CONFIRMED, while
    // genuinely uncertain budget ("TBD", "maybe") stays UNCLEAR.
    const budget = result.findings.find((f) => f.category === "Budget");
    expect(budget?.status).toBe("confirmed");

    const deadline = result.findings.find(
      (f) => f.category === "Deadline" || f.category === "Development duration",
    );
    expect(deadline?.status).toBe("unclear");

    const tech = result.findings.find((f) => f.category === "Technology preferences");
    expect(tech?.status).toBe("unclear");
    expect(
      result.findings.some((f) => f.status === "missing" && ["Budget", "Deadline"].includes(f.category)),
    ).toBe(false);
  });

  it("Test 6: recognizes synonyms and wording variations for budget, deadlines, deliverables, and audiences", () => {
    const cases = [
      {
        request: "Mobile app built for university students. Estimated cost Rs. 10 lakh. 6-week delivery.",
        expectBudgetStatus: "confirmed",
        expectDeadlineStatus: "confirmed",
        expectAudienceStatus: "confirmed",
      },
      {
        request: "Create a SaaS platform aimed at freelancers with documentation. Budget: £15k–£20k. Launch by March 2027.",
        expectBudgetStatus: "confirmed",
        expectDeadlineStatus: "confirmed",
        expectAudienceStatus: "confirmed",
      },
      {
        request: "Develop a web portal designed for small businesses. Investment is USD 25,000. Complete in 3 months.",
        expectBudgetStatus: "confirmed",
        expectDeadlineStatus: "confirmed",
        expectAudienceStatus: "confirmed",
      },
    ] as const;

    for (const testCase of cases) {
      const result = assertValidAndWarningFree(testCase.request);
      expect(result.findings.find((f) => f.category === "Budget")?.status).toBe(
        testCase.expectBudgetStatus,
      );
      expect(
        result.findings.find(
          (f) =>
            f.category === "Deadline" ||
            f.category === "Development duration" ||
            f.category === "MVP launch deadline",
        )?.status,
      ).toBe(testCase.expectDeadlineStatus);
      expect(result.findings.find((f) => f.category === "Target audience")?.status).toBe(
        testCase.expectAudienceStatus,
      );
    }
  });

  it("Test 7: surfaces conflicting budget and timeline statements as UNCLEAR without picking one", () => {
    const request =
      "Build a web application for retail teams. Budget is $10,000. Later note: our approved budget is $45,000. Launch within 6 weeks. Delivery deadline is within 6 months.";

    const result = assertValidAndWarningFree(request);

    const budgetFindings = result.findings.filter((f) => f.category === "Budget");
    expect(budgetFindings).toHaveLength(1);
    expect(budgetFindings[0].status).toBe("unclear");
    expect(budgetFindings[0].content).toMatch(/conflicting/i);
    expect(budgetFindings[0].citations.length).toBeGreaterThanOrEqual(2);

    const deadlineFindings = result.findings.filter((f) => f.category === "Deadline");
    expect(deadlineFindings).toHaveLength(1);
    expect(deadlineFindings[0].status).toBe("unclear");
    expect(deadlineFindings[0].content).toMatch(/conflicting/i);
    expect(deadlineFindings[0].citations.length).toBeGreaterThanOrEqual(2);

    expect(
      result.questions.some((q) => q.priority === 1 && /conflicting budget/i.test(q.text)),
    ).toBe(true);
    expect(
      result.questions.some((q) => q.priority === 1 && /conflicting timeline/i.test(q.text)),
    ).toBe(true);
  });

  it("meets quantitative evaluation metrics across multi-domain gold requests", () => {
    const goldSet = [
      {
        request:
          "Web-based appointment booking platform for independent clinics. Budget: ₹5–8 lakh. MVP launch within 12 weeks. Features: cancellation, rescheduling, notifications. Tech: Next.js, PostgreSQL.",
        mustConfirm: ["Budget", "Deadline", "Target audience", "Technology preferences"],
        mustNotBeMissing: ["Budget", "Deadline", "Target audience", "Pages and features"],
      },
      {
        request:
          "E-commerce marketplace for local artisans with product catalogue, cart, checkout, and Razorpay integration. Budget: ₹12 lakh. Target launch: Q3 2027.",
        mustConfirm: ["Budget", "Deadline", "Target audience", "Integrations"],
        mustNotBeMissing: ["Budget", "Deadline", "Target audience", "Pages and features"],
      },
      {
        request:
          "AI/ML forecasting model for supply chain analysts using historical data. Target accuracy 90%. Deployed on Azure with batch inference. Budget: $40,000. Timeline: 4 months.",
        mustConfirm: ["Budget", "Deadline", "Target audience", "Dataset", "Deployment and hosting"],
        mustNotBeMissing: ["Budget", "Deadline", "Target audience", "Dataset"],
      },
      {
        request:
          "Build a multi-tenant SaaS analytics dashboard for enterprise executives with SSO, audit logs, and CSV export. Budget: $60,000. Deadline: November 30, 2027.",
        mustConfirm: ["Budget", "Deadline", "Target audience", "Security and compliance"],
        mustNotBeMissing: ["Budget", "Deadline", "Target audience"],
      },
    ];

    let totalExpectedConfirmed = 0;
    let totalMatchedConfirmed = 0;
    let totalForbiddenMissingChecked = 0;
    let falseMissingCount = 0;
    let duplicateQuestions = 0;

    const missedConfirmed: string[] = [];
    for (const item of goldSet) {
      const result = assertValidAndWarningFree(item.request);
    const confirmedCats = new Set(
        result.findings
          .filter((f) => f.status === "confirmed")
          .map((f) =>
            f.category === "Development duration" || f.category === "MVP launch deadline"
              ? "Deadline"
              : f.category,
          ),
      );
      const missingCats = new Set(
        result.findings.filter((f) => f.status === "missing").map((f) => f.category),
      );

      for (const cat of item.mustConfirm) {
        totalExpectedConfirmed += 1;
        if (confirmedCats.has(cat)) {
          totalMatchedConfirmed += 1;
        } else {
          missedConfirmed.push(`${cat}: ${item.request.slice(0, 40)}...`);
        }
      }
      for (const cat of item.mustNotBeMissing) {
        totalForbiddenMissingChecked += 1;
        if (missingCats.has(cat)) falseMissingCount += 1;
      }

      const qSet = new Set<string>();
      for (const q of result.questions) {
        const key = q.text.toLocaleLowerCase();
        if (qSet.has(key)) duplicateQuestions += 1;
        qSet.add(key);
      }

      // Priorities must stay sorted non-decreasing.
      for (let i = 1; i < result.questions.length; i += 1) {
        expect(result.questions[i].priority).toBeGreaterThanOrEqual(
          result.questions[i - 1].priority,
        );
      }
    }

    const recall = totalMatchedConfirmed / totalExpectedConfirmed;
    const falseMissingRate = falseMissingCount / totalForbiddenMissingChecked;
    expect(missedConfirmed).toEqual([]);
    expect(recall).toBe(1);
    expect(falseMissingRate).toBe(0);
    expect(duplicateQuestions).toBe(0);
  });
});
