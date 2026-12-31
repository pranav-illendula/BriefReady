import {
  budgetsContradict,
  buildCleanText,
  clipContent,
  extractAdditionalDeliverables,
  extractAudience,
  extractAudienceRoles,
  extractBudgets,
  extractBusinessProblem,
  extractContentOwnership,
  extractPagesAndFeatures,
  extractPrimaryDeliverable,
  extractProjectOverview,
  extractQuantitiesAndMetrics,
  extractSpecializedRequirements,
  extractTimelines,
  extractVagueTerms,
  isDeliveryScheduleRole,
  matchCitation,
  splitSource,
  timelinesContradict,
} from "./extractors";
import { consolidateFindings } from "./grouping";
import { deduplicateFindings } from "./normalize";
import { generatePrioritizedQuestions } from "./questions";
import type { AnalysisFinding, AnalysisResult, SourceCitation } from "./types";

const MAX_FINDINGS_OUTPUT = 80;

/**
 * General-purpose, offline deterministic brief analyzer.
 * Extraction, classification, missing-field verification, and question generation
 * operate purely on linguistic structure, commitment modality, temporal role,
 * and capability signals — with no per-industry branching.
 */
export function analyzeDeterministically(sourceText: string): AnalysisResult {
  const rawFindings: AnalysisFinding[] = [];

  const addFinding = (
    category: string,
    content: string,
    status: AnalysisFinding["status"],
    citations: SourceCitation[],
  ) => {
    const cleanContent = clipContent(content);
    if (!cleanContent) return;
    rawFindings.push({
      category,
      content: cleanContent,
      status,
      citations: status === "missing" ? [] : citations,
    });
  };

  const segments = splitSource(sourceText);
  const cleanText = buildCleanText(segments);

  // 1. Primary Deliverable (always kept first for backward compatibility).
  const deliverable = extractPrimaryDeliverable(sourceText, segments);
  if (deliverable) {
    addFinding("Deliverable", deliverable.content, "confirmed", [deliverable.citation]);
  } else {
    addFinding("Deliverable", "No specific deliverable was identified.", "missing", []);
  }

  // 2. Project overview & Business problem (only emitted when stated).
  const overview = extractProjectOverview(sourceText, segments);
  if (
    overview &&
    overview.content.length >= 24 &&
    overview.content.toLocaleLowerCase() !== deliverable?.content.toLocaleLowerCase()
  ) {
    addFinding("Project overview", overview.content, "confirmed", [overview.citation]);
  }

  const businessProblem = extractBusinessProblem(sourceText, segments);
  if (businessProblem) {
    addFinding("Business problem", businessProblem.content, "confirmed", [
      businessProblem.citation,
    ]);
  }

  // 3. Budget and currency (approximate explicit amounts are CONFIRMED).
  const budgets = extractBudgets(sourceText, segments);
  const hasBudgetContradiction = budgetsContradict(budgets);
  let hasBudget = false;
  let hasBudgetUnclear = false;
  let hasBudgetMissingCurrency = false;

  if (hasBudgetContradiction) {
    hasBudget = true;
    hasBudgetUnclear = true;
    addFinding(
      "Budget",
      `Conflicting budget statements found: ${budgets.map((b) => b.raw).join(" vs ")}`,
      "unclear",
      budgets.map((b) => b.citation),
    );
  } else if (budgets.length > 0) {
    hasBudget = true;
    const primary = budgets[0];
    if (!primary.hasCurrency) {
      hasBudgetMissingCurrency = true;
      hasBudgetUnclear = true;
      addFinding("Budget", primary.raw, "unclear", [primary.citation]);
    } else if (primary.isUncertain) {
      hasBudgetUnclear = true;
      addFinding("Budget", primary.raw, "unclear", [primary.citation]);
    } else {
      addFinding("Budget", primary.raw, "confirmed", [primary.citation]);
    }
  }

  // Handle explicitly uncertain budget statements without a numeric amount (e.g. "Budget is TBD").
  if (budgets.length === 0) {
    const uncertainBudgetSeg = segments.find((seg) =>
      /\b(?:budget|cost|pricing|funding)\b[^.!?\r\n]{0,45}\b(?:tbd|to\s+be\s+(?:decided|determined|confirmed)|pending(?:\s+approval)?|not\s+(?:sure|decided|set|final(?:ized)?)|undecided|unclear|flexible|open)\b/i.test(
        seg.text,
      ),
    );
    if (uncertainBudgetSeg) {
      hasBudget = true;
      hasBudgetUnclear = true;
      addFinding("Budget", uncertainBudgetSeg.text, "unclear", [
        {
          quote: uncertainBudgetSeg.text,
          start: uncertainBudgetSeg.start,
          end: uncertainBudgetSeg.end,
        },
      ]);
    }
  }

  // 4. Temporal semantics: separate delivery schedules from support/maintenance/contract periods.
  const allTimelines = extractTimelines(sourceText, segments);
  const deliveryTimelines = allTimelines.filter((item) => isDeliveryScheduleRole(item.role));
  const nonDeliveryTimelines = allTimelines.filter((item) => !isDeliveryScheduleRole(item.role));

  const { terms: vagueTermHits, vagueScope } = extractVagueTerms(sourceText, segments);
  const impreciseTiming = vagueTermHits.find((item) => item.isTiming) ?? null;
  const hasTimelineContradiction = timelinesContradict(deliveryTimelines);
  let hasTimeline = false;
  let hasTimelineUnclear = false;

  if (hasTimelineContradiction) {
    hasTimeline = true;
    hasTimelineUnclear = true;
    addFinding(
      "Deadline",
      `Conflicting timeline statements found: ${deliveryTimelines.map((t) => t.raw).join(" vs ")}`,
      "unclear",
      deliveryTimelines.map((t) => t.citation),
    );
  } else if (deliveryTimelines.length > 0) {
    hasTimeline = true;
    const seen = new Set<string>();
    for (const item of deliveryTimelines) {
      const key = `${item.role}::${item.raw.toLocaleLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (item.isTentative) {
        hasTimelineUnclear = true;
        addFinding(item.role, item.raw, "unclear", [item.citation]);
      } else {
        addFinding(item.role, item.raw, "confirmed", [item.citation]);
      }
      if (seen.size >= 3) break;
    }
  } else if (impreciseTiming) {
    hasTimeline = true;
    hasTimelineUnclear = true;
    const cit =
      matchCitation(sourceText, impreciseTiming.segment, impreciseTiming.term) ??
      impreciseTiming.citation;
    addFinding("Deadline", impreciseTiming.term, "unclear", [cit]);
  }

  // Always emit non-delivery temporal findings (start date, post-launch support, maintenance, contract).
  for (const item of nonDeliveryTimelines) {
    addFinding(item.role, item.raw, item.isTentative ? "unclear" : "confirmed", [
      item.citation,
    ]);
  }

  // 5. Target audience and distinct actor roles (never matches adjacent tech layers).
  const audience = extractAudience(sourceText, segments);
  let hasAudience = false;
  let hasAudienceUnclear = false;
  if (audience) {
    hasAudience = true;
    hasAudienceUnclear = audience.status === "unclear";
    addFinding("Target audience", audience.content, audience.status, [audience.citation]);
  }
  const extraRoles = extractAudienceRoles(sourceText, segments);
  for (const role of extraRoles) {
    if (
      audience &&
      audience.content.toLocaleLowerCase().includes(role.content.toLocaleLowerCase())
    ) {
      continue;
    }
    hasAudience = true;
    addFinding("User roles", role.content, "confirmed", [role.citation]);
  }

  // 6. Pages, features, modules, and functional requirements.
  const { pages, features, functionalItems } = extractPagesAndFeatures(sourceText, segments);
  const hasExplicitScope =
    pages.length > 0 || features.length > 0 || functionalItems.length > 0;

  for (const page of pages) {
    addFinding("Pages and features", page.content, page.status, [page.citation]);
  }
  for (const feature of features) {
    addFinding("Pages and features", feature.content, feature.status, [feature.citation]);
  }
  for (const functional of functionalItems) {
    addFinding("Functional requirements", functional.content, functional.status, [
      functional.citation,
    ]);
  }

  if (vagueScope) {
    addFinding("Pages and features", vagueScope.term, "unclear", [vagueScope.citation]);
  }

  // 7. Additional explicit deliverables.
  const additionalDeliverables = extractAdditionalDeliverables(sourceText, segments);
  for (const item of additionalDeliverables.items) {
    if (
      deliverable &&
      item.content.toLocaleLowerCase() === deliverable.content.toLocaleLowerCase()
    ) {
      continue;
    }
    addFinding("Deliverables", item.content, "confirmed", [item.citation]);
  }

  // 8. Universal engineering dimensions (explicit tech preferences stay confirmed).
  const specialized = extractSpecializedRequirements(sourceText, segments);
  for (const item of specialized) {
    addFinding(item.category, item.content, item.status, [item.citation]);
  }

  // 9. Universal quantities, percentages, and business scale constraints.
  const metrics = extractQuantitiesAndMetrics(sourceText, segments);
  for (const metric of metrics) {
    addFinding(metric.category, metric.content, metric.status, [metric.citation]);
  }

  // 10. Content / asset ownership.
  const contentOwnership = extractContentOwnership(sourceText, segments);
  if (contentOwnership) {
    addFinding("Content ownership", contentOwnership.content, "confirmed", [
      contentOwnership.citation,
    ]);
  }

  // 11. Vague subjective terms needing clarification.
  const nonTimingVagueTerms: string[] = [];
  for (const item of vagueTermHits) {
    addFinding("Needs clarification", item.term, "unclear", [item.citation]);
    if (!item.isTiming) nonTimingVagueTerms.push(item.term);
  }

  // 12. Whole-request signal verification BEFORE emitting any Missing finding.
  const hasAnyBudgetMention =
    hasBudget ||
    /\b(?:budget|cost|price|pricing|funding|investment|₹|rs\.?|inr|\$|usd|€|eur|£|gbp|¥|jpy|cad|aud|sgd|chf|aed|lakh|lac|crore)\b/i.test(
      cleanText,
    );

  const hasAnyTimelineMention =
    hasTimeline ||
    /\b(?:within|by|due|deadline|launch|timeline|timeframe|schedule|sprint)\s+(?:\w+\s+){0,2}(?:day|days|week|weeks|month|months|quarter|year|20\d{2})\b/i.test(
      cleanText,
    );

  const hasAnyAudienceMention =
    hasAudience ||
    /\b(?:target\s+audience|target\s+users?|end\s+users?|stakeholders?|beneficiaries?|users?\s+(?:are|include|will))\b/i.test(
      cleanText,
    );

  const needsContentOwner =
    /\b(?:website|web\s+site|landing\s+page|marketing\s+site|portfolio|brochure|blog|cms|copy|photographs?|photos?|editorial)\b/i.test(
      cleanText,
    ) &&
    !/\b(?:platform|portal|api|pipeline|backend|microservice|engine|model|saas|dashboard|marketplace)\b/i.test(
      cleanText,
    );

  const handlesSensitiveData =
    /\b(?:patient|medical|health|clinical|prescription|financial|banking|transaction|invoice|payroll|tax|credit\s+card|personal\s+data|pii|kyc|identity|passport|ssn|legal|student|minor|children|records?|booking|appointment|sensitive\s+data|regulated)\b/i.test(
      cleanText,
    );
  const hasAnyComplianceMention =
    specialized.some((item) => item.category === "Security and compliance") ||
    /\b(?:hipaa|gdpr|dpdp|disha|soc\s*2|iso\s*27001|pci[- ]?dss|ccpa|ferpa|sox|compliance|regulatory|encryption|encrypted|data\s+protection|privacy\s+law|audit\s+log)\b/i.test(
      cleanText,
    );

  const involvesTransactions =
    /\b(?:e-?commerce|store|shop|marketplace|checkout|shopping\s+cart|cart|order\s+management|subscription|paid|booking|appointment|billing|invoice|invoicing|monetiz|payment|tariff)\b/i.test(
      cleanText,
    );
  const hasPaymentProvider =
    /\b(?:stripe|razorpay|paypal|square|adyen|payu|payment\s+gateway|online\s+payments?|payments?|subscription\s+billing)\b/i.test(
      cleanText,
    );

  const hasNotifications =
    /\b(?:notifications?|alerts?|reminders?|sms|email\s+alerts?|push\s+notifications?|messaging)\b/i.test(
      cleanText,
    );
  const hasNotificationProvider =
    /\b(?:twilio|sendgrid|mailgun|aws\s+ses|ses|resend|fcm|firebase\s+cloud\s+messaging|onesignal|whatsapp\s+business)\b/i.test(
      cleanText,
    );

  const needsDataSource =
    /\b(?:machine\s+learning|deep\s+learning|ai\s*\/\s*ml|ml\s+model|predictive|forecast(?:ing)?|classifier|classification|recommendation\s+engine|analytics\s+(?:platform|dashboard)|bi\s+dashboard|nlp|computer\s+vision|fine[- ]?tun|model\s+training|rag\s+pipeline)\b/i.test(
      cleanText,
    );
  const hasDataSource =
    specialized.some((item) => item.category === "Dataset") ||
    /\b(?:dataset|training\s+data|corpus|labeled\s+data|annotated\s+data|historical\s+data|csv|parquet|data\s+source|data\s+warehouse|bigquery|snowflake|existing\s+database|postgresql|mysql|mongodb)\b/i.test(
      cleanText,
    );

  const needsModelMetrics =
    /\b(?:machine\s+learning|deep\s+learning|ml\s+model|classifier|classification|regression|forecast(?:ing)?|object\s+detection|recommendation\s+engine|fine[- ]?tun|neural\s+network)\b/i.test(
      cleanText,
    );
  const hasModelMetrics =
    specialized.some(
      (item) =>
        item.category === "Model requirements" &&
        /\b(?:accuracy|precision|recall|f1|auc|rmse|mae)\b/i.test(item.content),
    ) ||
    /\b(?:accuracy|precision|recall|f1|auc|rmse|mae)\s*(?:of|>=|>|above|at\s+least)?\s*\d/i.test(
      cleanText,
    );

  const needsInferenceMode = needsModelMetrics;
  const hasInferenceMode =
    specialized.some((item) => item.category === "Inference requirements") ||
    /\b(?:real[- ]?time|batch|streaming|edge|on[- ]?device)\s+(?:inference|prediction|scoring)\b/i.test(
      cleanText,
    );

  const hasMultiRoleOrOrgAccess =
    /\b(?:multi[- ]?tenant|tenant|workspace|organization|organizations|onboarding|role[- ]?based|rbac|admin\s+panel|multiple\s+roles|self[- ]?register)\b/i.test(
      cleanText,
    );
  const hasAccessOrOnboardingDefined =
    /\b(?:rbac|role[- ]?based\s+access|sso|saml|self[- ]?onboarding|self[- ]?register|admin\s+approv|invite[- ]?only)\b/i.test(
      cleanText,
    );

  const hasInventoryOrFulfillmentScope =
    /\b(?:inventory|stock|sku|warehouse|shipping|fulfillment|courier|order\s+management|storefront|e-?commerce|online\s+store|marketplace)\b/i.test(
      cleanText,
    );
  const hasInventoryDefined =
    /\b(?:inventory\s+(?:management|tracking|sync)|stock\s+(?:management|tracking)|sku|warehouse)\b/i.test(
      cleanText,
    );
  const hasShippingDefined =
    /\b(?:shipping|fulfillment|courier|delivery\s+partner|tax(?:es)?|gst|vat)\b/i.test(
      cleanText,
    );

  const needsMobilePlatforms =
    /\b(?:mobile\s+app(?:lication)?|smartphone\s+app|phone\s+app)\b/i.test(cleanText);
  const hasMobilePlatforms =
    /\b(?:ios|android|react\s+native|flutter|swiftui|kotlin|cross[- ]?platform)\b/i.test(
      cleanText,
    );

  const hasTechStack = specialized.some(
    (item) => item.category === "Technology preferences" && item.status === "confirmed",
  );
  const hasTechUnclear = specialized.some(
    (item) => item.category === "Technology preferences" && item.status === "unclear",
  );
  const hasDeployment =
    specialized.some((item) => item.category === "Deployment and hosting") ||
    /\b(?:aws|gcp|azure|vercel|netlify|docker|kubernetes|cloud\s+hosting|on[- ]?prem(?:ise)?|self[- ]?hosted|vps|deploy(?:ment)?\s+(?:to|on|in)\s+\w+)\b/i.test(
      cleanText,
    );
  const hasMaintenance =
    nonDeliveryTimelines.some(
      (item) => item.role === "Post-launch support" || item.role === "Maintenance period",
    ) ||
    specialized.some((item) => item.category === "Maintenance and support") ||
    /\b(?:maintenance|post[- ]?launch|support\s+plan|retainer|warranty|ongoing\s+support)\b/i.test(
      cleanText,
    );

  const needsDeploymentTarget = !needsContentOwner;
  const needsMaintenancePlan = !needsContentOwner;

  // Emit genuinely missing core fields.
  if (!hasAnyAudienceMention) {
    addFinding("Target audience", "No target audience is specified.", "missing", []);
  }
  if (!hasExplicitScope && !vagueScope) {
    addFinding(
      "Pages and features",
      needsContentOwner
        ? "Specific pages and features are not provided."
        : "Specific functional requirements or modules are not provided.",
      "missing",
      [],
    );
  }
  if (!hasAnyTimelineMention) {
    addFinding("Deadline", "No specific delivery timeline or deadline is provided.", "missing", []);
  }
  if (!hasAnyBudgetMention) {
    addFinding("Budget", "No budget range or currency is specified.", "missing", []);
  }

  // Emit genuinely missing signal-triggered fields.
  if (needsContentOwner && !contentOwnership) {
    addFinding(
      "Content ownership",
      "Responsibility for providing content is not specified.",
      "missing",
      [],
    );
  }
  if (handlesSensitiveData && !hasAnyComplianceMention) {
    addFinding(
      "Security and compliance",
      "Data protection, privacy, or regulatory compliance requirements are not specified.",
      "missing",
      [],
    );
  }
  if (needsDataSource && !hasDataSource) {
    addFinding(
      "Dataset",
      "Required source data or dataset availability is not specified.",
      "missing",
      [],
    );
  }
  if (involvesTransactions && !hasPaymentProvider) {
    addFinding(
      "Integrations",
      "Payment processing or billing integration details are not specified.",
      "missing",
      [],
    );
  }

  // Semantic deduplication + same-span consolidation preserving every exact citation
  // and underlying sub-requirement while preventing fragmented confirmed detail overload.
  const findings = consolidateFindings(
    deduplicateFindings(rawFindings),
    sourceText,
  ).slice(0, MAX_FINDINGS_OUTPUT);

  // Dynamically generated, deduplicated, validated, prioritized questions.
  const questions = generatePrioritizedQuestions(
    {
      cleanText,
      hasDeliverable: Boolean(deliverable),
      hasScope: hasExplicitScope,
      hasVagueScope: Boolean(vagueScope),
      hasBudget: hasAnyBudgetMention,
      hasBudgetUnclear,
      hasBudgetMissingCurrency,
      hasBudgetContradiction,
      hasTimeline: hasAnyTimelineMention,
      hasTimelineUnclear,
      hasTimelineContradiction,
      impreciseTimingTerm:
        !hasTimelineContradiction && deliveryTimelines.length === 0
          ? impreciseTiming?.term
          : undefined,
      hasAudience: hasAnyAudienceMention,
      hasAudienceUnclear,
      needsContentOwner,
      hasContentOwner: Boolean(contentOwnership),
      handlesSensitiveData,
      hasCompliance: hasAnyComplianceMention,
      involvesTransactions,
      hasPaymentProvider,
      hasNotifications,
      hasNotificationProvider,
      needsDataSource,
      hasDataSource,
      needsModelMetrics,
      hasModelMetrics,
      needsInferenceMode,
      hasInferenceMode,
      hasMultiRoleOrOrgAccess,
      hasAccessOrOnboardingDefined,
      hasInventoryOrFulfillmentScope,
      hasInventoryDefined,
      hasShippingDefined,
      needsMobilePlatforms,
      hasMobilePlatforms,
      needsDeploymentTarget,
      hasDeployment,
      hasTechStack,
      hasTechUnclear,
      needsMaintenancePlan,
      hasMaintenance,
      vagueTerms: nonTimingVagueTerms,
    },
    10,
  );

  return { findings, questions };
}
