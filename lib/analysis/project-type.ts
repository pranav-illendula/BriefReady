export type ProjectType =
  | "healthcare"
  | "ecommerce"
  | "ai-ml"
  | "saas"
  | "mobile-app"
  | "dashboard-analytics"
  | "website"
  | "web-app"
  | "custom-software";

export type ProjectTypeMatch = {
  primary: ProjectType;
  detected: ProjectType[];
  scores: Record<ProjectType, number>;
};

type WeightedPattern = {
  pattern: RegExp;
  weight: number;
};

const PROJECT_TYPE_SIGNALS: Record<ProjectType, WeightedPattern[]> = {
  healthcare: [
    { pattern: /\b(?:healthcare|health\s*care|healthtech|medical|telemedicine|telehealth)\b/i, weight: 3 },
    { pattern: /\b(?:clinic|clinics|hospital|hospitals|doctor|doctors|physician|physicians|patient|patients|dental|pharmacy|diagnostic)\b/i, weight: 2 },
    { pattern: /\b(?:appointment(?:s|\s+booking|\s+scheduling)?|ehr|emr|fhir|hl7|hipaa|disha|prescription|consultation)\b/i, weight: 2 },
  ],
  ecommerce: [
    { pattern: /\b(?:e-?commerce|online\s+store|online\s+shop|marketplace|storefront|retail\s+platform)\b/i, weight: 3 },
    { pattern: /\b(?:shopping\s+cart|cart\s+and\s+checkout|checkout|product\s+catalog(?:ue)?|sku|inventory|order\s+management|wishlist)\b/i, weight: 2 },
    { pattern: /\b(?:payment\s+gateway|stripe|razorpay|paypal|shipping|fulfillment|refunds?|coupons?)\b/i, weight: 1 },
  ],
  "ai-ml": [
    { pattern: /\b(?:machine\s+learning|deep\s+learning|ai\s*\/\s*ml|ml\s+model|llm|rag|nlp|computer\s+vision|neural\s+network|predictive\s+model|recommendation\s+engine|classifier|sentiment\s+analysis)\b/i, weight: 3 },
    { pattern: /\b(?:dataset|datasets|training\s+data|model\s+training|fine[- ]?tun(?:e|ing)|inference|accuracy|precision|recall|f1(?:\s+score)?|embeddings?|vector\s+database|eval(?:uation)?\s+pipeline)\b/i, weight: 2 },
    { pattern: /\b(?:pytorch|tensorflow|scikit[- ]?learn|huggingface|hugging\s+face|xgboost|onnx|gpu\s+server|triton|mlops)\b/i, weight: 2 },
  ],
  saas: [
    { pattern: /\b(?:saas|software\s+as\s+a\s+service|multi[- ]?tenant|subscription\s+platform|b2b\s+platform)\b/i, weight: 3 },
    { pattern: /\b(?:subscription(?:s|\s+billing)?|pricing\s+tiers?|billing\s+plans?|tenant|tenants|workspace(?:s)?|seat[- ]?based|free\s+trial|onboarding\s+flow)\b/i, weight: 2 },
    { pattern: /\b(?:rbac|sso|api\s+keys?|usage\s+metering|churn|self[- ]?serve)\b/i, weight: 1 },
  ],
  "mobile-app": [
    { pattern: /\b(?:mobile\s+app(?:lication)?|ios\s+(?:and|&)\s+android|android\s+(?:and|&)\s+ios|ios\s+app|android\s+app|react\s+native|flutter|swiftui|kotlin\s+multiplatform)\b/i, weight: 3 },
    { pattern: /\b(?:app\s+store|play\s+store|google\s+play|push\s+notifications?|offline[- ]?first|biometric\s+login|face\s+id|mobile[- ]?first\s+app)\b/i, weight: 2 },
  ],
  "dashboard-analytics": [
    { pattern: /\b(?:analytics\s+platform|analytics\s+dashboard|bi\s+dashboard|business\s+intelligence|reporting\s+platform|reporting\s+dashboard|admin\s+dashboard)\b/i, weight: 3 },
    { pattern: /\b(?:kpi(?:s)?|metrics?|data\s+visualization|charts?|drill[- ]?down|etl|data\s+warehouse|scheduled\s+reports?|cohort|forecasting\s+dashboard)\b/i, weight: 2 },
    { pattern: /\b(?:dashboard|dashboards)\b/i, weight: 1 },
  ],
  website: [
    { pattern: /\b(?:portfolio\s+website|marketing\s+site|marketing\s+website|company\s+website|business\s+website|brochure\s+site|landing\s+page|corporate\s+site)\b/i, weight: 3 },
    { pattern: /\b(?:home|about|contact|blog|testimonials?|case\s+studies|services?)\s+pages?\b/i, weight: 2 },
    { pattern: /\b(?:website|web\s+site|seo|cms|copy\s+and\s+(?:images|photographs|photos))\b/i, weight: 1 },
  ],
  "web-app": [
    { pattern: /\b(?:web[- ]?based\s+(?:platform|app(?:lication)?|system|portal|tool)|web\s+app(?:lication)?|web\s+portal|booking\s+platform|customer\s+portal|client\s+portal)\b/i, weight: 3 },
    { pattern: /\b(?:authentication|user\s+accounts?|role[- ]?based|rest\s+api|graphql|database|postgresql|mysql|mongodb|next\.?js|react|vue|angular|django|node\.?js|fastapi)\b/i, weight: 1 },
    { pattern: /\b(?:workflow|notifications?|crud|scheduling|rescheduling|cancellation)\b/i, weight: 1 },
  ],
  "custom-software": [
    { pattern: /\b(?:custom\s+software|enterprise\s+software|internal\s+tool|erp|crm|automation\s+system|desktop\s+app(?:lication)?|backend\s+system|microservice(?:s)?|cli\s+tool|integration\s+platform)\b/i, weight: 3 },
    { pattern: /\b(?:legacy\s+migration|api\s+integration|data\s+pipeline|batch\s+processing|workflow\s+automation|internal\s+operations)\b/i, weight: 2 },
  ],
};

const ALL_PROJECT_TYPES: ProjectType[] = [
  "healthcare",
  "ecommerce",
  "ai-ml",
  "saas",
  "mobile-app",
  "dashboard-analytics",
  "website",
  "web-app",
  "custom-software",
];

// When scores tie, prefer more domain-specific categories over generic ones.
const SPECIFICITY_ORDER: ProjectType[] = [
  "healthcare",
  "ecommerce",
  "ai-ml",
  "saas",
  "mobile-app",
  "dashboard-analytics",
  "website",
  "web-app",
  "custom-software",
];

export function detectProjectType(sourceText: string): ProjectTypeMatch {
  const scores: Record<ProjectType, number> = {
    healthcare: 0,
    ecommerce: 0,
    "ai-ml": 0,
    saas: 0,
    "mobile-app": 0,
    "dashboard-analytics": 0,
    website: 0,
    "web-app": 0,
    "custom-software": 0,
  };

  for (const type of ALL_PROJECT_TYPES) {
    let score = 0;
    for (const signal of PROJECT_TYPE_SIGNALS[type]) {
      if (signal.pattern.test(sourceText)) {
        score += signal.weight;
      }
    }
    scores[type] = score;
  }

  // Require at least 2 points (or 1 if it's the only signal) to consider a category detected.
  const detected = SPECIFICITY_ORDER.filter((type) => scores[type] >= 2).sort(
    (left, right) => {
      if (scores[right] !== scores[left]) return scores[right] - scores[left];
      return SPECIFICITY_ORDER.indexOf(left) - SPECIFICITY_ORDER.indexOf(right);
    },
  );

  if (detected.length > 0) {
    return {
      primary: detected[0],
      detected,
      scores,
    };
  }

  const weakMatches = SPECIFICITY_ORDER.filter((type) => scores[type] > 0).sort(
    (left, right) => scores[right] - scores[left],
  );

  return {
    primary: weakMatches[0] ?? "custom-software",
    detected: weakMatches,
    scores,
  };
}
