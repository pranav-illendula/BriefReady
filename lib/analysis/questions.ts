import type { AnalysisQuestion } from "./types";

/**
 * Capability- and signal-driven coverage summary.
 * Contains zero industry-specific flags — every boolean reflects a general
 * engineering, operational, or commercial dimension observed in the request.
 */
export type QuestionCoverage = {
  cleanText: string;
  hasDeliverable: boolean;
  hasScope: boolean;
  hasVagueScope: boolean;
  hasBudget: boolean;
  hasBudgetUnclear: boolean;
  hasBudgetMissingCurrency: boolean;
  hasBudgetContradiction: boolean;
  hasTimeline: boolean;
  hasTimelineUnclear: boolean;
  hasTimelineContradiction: boolean;
  impreciseTimingTerm?: string;
  hasAudience: boolean;
  hasAudienceUnclear: boolean;

  // Universal content & ownership signals
  needsContentOwner: boolean;
  hasContentOwner: boolean;

  // Sensitive / regulated data signals (any industry)
  handlesSensitiveData: boolean;
  hasCompliance: boolean;

  // Monetary transaction / monetization signals
  involvesTransactions: boolean;
  hasPaymentProvider: boolean;

  // External communication / notification channel signals
  hasNotifications: boolean;
  hasNotificationProvider: boolean;

  // Data-intensive / predictive / analytics signals
  needsDataSource: boolean;
  hasDataSource: boolean;
  needsModelMetrics: boolean;
  hasModelMetrics: boolean;
  needsInferenceMode: boolean;
  hasInferenceMode: boolean;

  // Platform / access / fulfillment / operational signals
  hasMultiRoleOrOrgAccess: boolean;
  hasAccessOrOnboardingDefined: boolean;
  hasInventoryOrFulfillmentScope: boolean;
  hasInventoryDefined: boolean;
  hasShippingDefined: boolean;
  needsMobilePlatforms: boolean;
  hasMobilePlatforms: boolean;
  needsDeploymentTarget: boolean;
  hasDeployment: boolean;
  hasTechStack: boolean;
  hasTechUnclear: boolean;
  needsMaintenancePlan: boolean;
  hasMaintenance: boolean;

  // Subjective / ambiguous wording observed in the request
  vagueTerms: string[];
};

type CandidateQuestion = {
  topic: string;
  text: string;
  priority: AnalysisQuestion["priority"];
};

const STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "be", "to", "of", "for", "in", "on", "with",
  "and", "or", "this", "that", "what", "which", "who", "when", "how", "will",
  "should", "do", "does", "need", "must", "can", "you", "your", "project",
  "platform", "request", "include", "included", "there", "any", "system",
]);

function significantTokens(text: string): Set<string> {
  return new Set(
    text
      .toLocaleLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

function isNearDuplicate(left: string, right: string): boolean {
  if (left.toLocaleLowerCase() === right.toLocaleLowerCase()) return true;
  const a = significantTokens(left);
  const b = significantTokens(right);
  if (a.size === 0 || b.size === 0) return false;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 && intersection / union >= 0.6;
}

/**
 * Generates prioritized, deduplicated, validated questions directly from
 * unresolved requirements and detected capability signals.
 *
 * Priorities:
 * - P1: Critical contradictions, missing core scope, compliance, core dataset/metrics.
 * - P2: Implementation decisions (timeline, integrations, providers, access, audience).
 * - P3: Budget clarification (unless contradicting), hosting/deployment, maintenance.
 */
export function generatePrioritizedQuestions(
  coverage: QuestionCoverage,
  maxQuestions = 10,
): AnalysisQuestion[] {
  const candidates: CandidateQuestion[] = [];
  const usedTopics = new Set<string>();

  const push = (
    topic: string,
    text: string,
    priority: AnalysisQuestion["priority"],
  ) => {
    if (usedTopics.has(topic)) return;
    if (candidates.some((c) => isNearDuplicate(c.text, text))) return;
    usedTopics.add(topic);
    candidates.push({ topic, text, priority });
  };

  // 1. Contradictions (always P1 — materially blocks planning)
  if (coverage.hasBudgetContradiction) {
    push(
      "budget",
      "There are conflicting budget figures in the request — which budget range is approved?",
      1,
    );
  } else if (coverage.hasBudgetMissingCurrency) {
    push(
      "budget",
      "Which currency applies to the stated budget?",
      3,
    );
  } else if (coverage.hasBudgetUnclear) {
    push(
      "budget",
      "Can you clarify the expected budget range when you're ready?",
      3,
    );
  } else if (!coverage.hasBudget) {
    push(
      "budget",
      "What is the target budget range for this project?",
      3,
    );
  }

  if (coverage.hasTimelineContradiction) {
    push(
      "deadline",
      "There are conflicting timeline or deadline statements — which delivery schedule should we plan around?",
      1,
    );
  } else if (coverage.impreciseTimingTerm) {
    push(
      "deadline",
      `What exact delivery date should “${coverage.impreciseTimingTerm}” mean?`,
      2,
    );
  } else if (coverage.hasTimelineUnclear) {
    push(
      "deadline",
      "Can you confirm the target launch date or delivery timeline?",
      2,
    );
  } else if (!coverage.hasTimeline) {
    push("deadline", "What is the target delivery date?", 2);
  }

  // 2. Scope & audience gaps
  if (coverage.hasVagueScope) {
    push("scope", "Which exact pages or features should be included?", 1);
  } else if (!coverage.hasScope) {
    push(
      "scope",
      coverage.needsContentOwner
        ? "Which pages and features should the deliverable include?"
        : "What core features and workflows should be included in the initial scope?",
      1,
    );
  }

  if (coverage.hasAudienceUnclear) {
    push(
      "audience",
      "Who specifically is the primary audience for this project?",
      2,
    );
  } else if (!coverage.hasAudience) {
    push("audience", "Who is the primary audience for this project?", 2);
  }

  // 3. Signal-driven architectural, compliance, and integration gaps (industry-agnostic)
  if (coverage.handlesSensitiveData && !coverage.hasCompliance) {
    push(
      "compliance",
      "Which data protection, privacy, or regulatory compliance requirements must this solution meet?",
      1,
    );
  }

  if (coverage.involvesTransactions && !coverage.hasPaymentProvider) {
    push(
      "payments",
      "Should online payments be supported, and which payment provider and currencies are required?",
      coverage.needsContentOwner ? 2 : 1,
    );
  }

  if (coverage.hasNotifications && !coverage.hasNotificationProvider) {
    push(
      "notifications",
      "Which email, SMS, push, or messaging providers should be integrated for notifications?",
      2,
    );
  }

  if (coverage.needsDataSource && !coverage.hasDataSource) {
    push(
      "data-source",
      "Is the required source data or labeled dataset already available, or will collection and preparation be needed?",
      1,
    );
  }

  if (coverage.needsModelMetrics && !coverage.hasModelMetrics) {
    push(
      "model-metrics",
      "What accuracy or evaluation metric targets must the model meet for acceptance?",
      1,
    );
  }

  if (coverage.needsInferenceMode && !coverage.hasInferenceMode) {
    push(
      "inference-mode",
      "Do you need real-time low-latency predictions or scheduled batch processing?",
      2,
    );
  }

  if (coverage.hasMultiRoleOrOrgAccess && !coverage.hasAccessOrOnboardingDefined) {
    push(
      "access-onboarding",
      "How will user roles, permissions, and organization/account onboarding be managed?",
      2,
    );
  }

  if (coverage.needsMobilePlatforms && !coverage.hasMobilePlatforms) {
    push(
      "mobile-platforms",
      "Which mobile platforms should be targeted (iOS, Android, or both), and native or cross-platform?",
      1,
    );
  }

  if (coverage.hasInventoryOrFulfillmentScope && !coverage.hasInventoryDefined) {
    push(
      "inventory",
      "Do you need real-time stock/inventory tracking, item variants, or external catalog syncing?",
      2,
    );
  }

  if (coverage.hasInventoryOrFulfillmentScope && !coverage.hasShippingDefined) {
    push(
      "fulfillment",
      "Which shipping, tax, or fulfillment workflows need to be supported?",
      2,
    );
  }

  if (coverage.needsContentOwner && !coverage.hasContentOwner) {
    push(
      "content-ownership",
      "Who will provide the copy, images, and other content?",
      2,
    );
  }

  // 4. Ambiguous technology choices — NEVER ask if explicit technologies are already provided!
  if (coverage.hasTechUnclear && !coverage.hasTechStack) {
    push(
      "tech-stack",
      "Are there any required technologies, hosting constraints, or preferred stack choices?",
      2,
    );
  }

  for (const term of coverage.vagueTerms) {
    push(
      `vague-${term.toLocaleLowerCase()}`,
      `What do you mean by “${term}” in this request?`,
      2,
    );
  }

  // 5. Lower-priority operational questions
  if (coverage.needsDeploymentTarget && !coverage.hasDeployment) {
    push(
      "deployment",
      "Do you have a preferred cloud provider or hosting environment for deployment?",
      3,
    );
  }

  if (coverage.needsMaintenancePlan && !coverage.hasMaintenance) {
    push(
      "maintenance",
      "What level of post-launch maintenance, monitoring, or support is expected?",
      3,
    );
  }

  candidates.sort((left, right) => left.priority - right.priority);
  return candidates
    .slice(0, maxQuestions)
    .map(({ text, priority }) => ({ text, priority }));
}
