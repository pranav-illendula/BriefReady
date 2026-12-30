import type { AnalysisResult } from "../analysis/types";
import { validateAnalysisOutput } from "../analysis/validation";
import { ANALYSIS_JSON_SCHEMA, ANALYSIS_SYSTEM_INSTRUCTIONS } from "./analysis-schema";
import { identityTextSegment, remapProviderCitations } from "./citations";

export const LOCAL_MODEL_ID = "Llama-3.2-3B-Instruct-q4f16_1-MLC";
export const LOCAL_MODEL_LABEL = "Llama 3.2 3B Instruct (4-bit WebGPU)";
export const LOCAL_MODEL_ESTIMATED_MB = 2_264;
export const LOCAL_MAX_SOURCE_LENGTH = 8_000;
export const LOCAL_MIN_CITATION_VALIDITY = 0.95;

const LOCAL_SYSTEM_INSTRUCTIONS = [
  ANALYSIS_SYSTEM_INSTRUCTIONS,
  "Always extract at least one finding and concrete client questions whenever details are vague or missing.",
  "Always check for: Deliverable, Pages and features, Deadline, Target audience, Content ownership, and Budget.",
  "If you are unsure of UTF-16 offsets, set start to 0 and end to 0 but keep quote as an exact verbatim substring copied from <request>.",
  "For missing findings, set citations to [].",
  'Return JSON matching exactly: {"findings":[{"category":"Deliverable","content":"website","status":"confirmed","citations":[{"quote":"website","start":0,"end":0}]},{"category":"Quality","content":"modern","status":"unclear","citations":[{"quote":"modern","start":0,"end":0}]},{"category":"Deadline","content":"No delivery date specified.","status":"missing","citations":[]}],"questions":[{"text":"What is the target delivery date?","priority":1}]}.',
].join(" ");

export type LocalProgressReport = {
  progress: number;
  text: string;
};

export type WebGPUCheckResult =
  | { supported: true }
  | { supported: false; reason: string };

export type LocalQualityMetrics = {
  totalCitations: number;
  validCitations: number;
  citationValidity: number;
  unsupportedConfirmedCount: number;
  observedStatuses: string[];
};

export type LocalQualityGateResult =
  | {
      passed: true;
      analysis: AnalysisResult;
      warnings: string[];
      metrics: LocalQualityMetrics;
    }
  | {
      passed: false;
      reason: string;
      metrics: LocalQualityMetrics;
    };

export type FixtureQualityGateResult = {
  passed: boolean;
  citationValidity: number;
  triStateCoverage: boolean;
  unsupportedConfirmedCount: number;
  reasons: string[];
};

export type LocalAnalysisOutcome =
  | {
      status: "ok";
      analysis: AnalysisResult;
      warnings: string[];
      metrics: LocalQualityMetrics;
    }
  | {
      status: "rejected" | "unavailable" | "failed";
      reason: string;
    };

type NavigatorWithGpu = Navigator & {
  gpu?: {
    requestAdapter: () => Promise<unknown | null>;
  };
};

type MinimalWebLLMEngine = {
  chat: {
    completions: {
      create: (request: {
        messages: { role: "system" | "user"; content: string }[];
        temperature?: number;
        max_tokens?: number;
        response_format?: { type: "json_object"; schema?: string };
      }) => Promise<{
        choices: { message?: { content?: string | null } }[];
      }>;
    };
  };
  unload?: () => Promise<void>;
};

let cachedEngine: MinimalWebLLMEngine | null = null;
let cachedModelId: string | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasWebGPUApi(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as NavigatorWithGpu;
  return Boolean(nav.gpu && typeof nav.gpu.requestAdapter === "function");
}

export async function checkWebGPUAvailability(): Promise<WebGPUCheckResult> {
  if (typeof navigator === "undefined") {
    return { supported: false, reason: "WebGPU is only available in the browser." };
  }
  const nav = navigator as NavigatorWithGpu;
  if (!nav.gpu || typeof nav.gpu.requestAdapter !== "function") {
    return {
      supported: false,
      reason:
        "This browser does not expose WebGPU. Local AI targets desktop Chrome or Edge on Windows.",
    };
  }
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) {
      return {
        supported: false,
        reason: "No compatible WebGPU graphics adapter was detected on this device.",
      };
    }
    return { supported: true };
  } catch {
    return {
      supported: false,
      reason: "WebGPU could not be initialized on this device.",
    };
  }
}

export function evaluateLocalQualityGate(
  rawOutput: unknown,
  sourceText: string,
): LocalQualityGateResult {
  const remapped = remapProviderCitations(
    rawOutput,
    sourceText,
    identityTextSegment(sourceText.length),
  );

  let totalCitations = 0;
  let validCitations = 0;
  let findingsCount = 0;
  let nonMissingCount = 0;
  let unsupportedConfirmedCount = 0;
  const observed = new Set<string>();
  const questionsCount =
    isRecord(remapped) && Array.isArray(remapped.questions)
      ? remapped.questions.length
      : 0;

  if (isRecord(remapped) && Array.isArray(remapped.findings)) {
    for (const rawFinding of remapped.findings) {
      if (!isRecord(rawFinding) || typeof rawFinding.status !== "string") continue;
      findingsCount += 1;
      observed.add(rawFinding.status);
      if (rawFinding.status === "missing") continue;

      nonMissingCount += 1;
      const citations = Array.isArray(rawFinding.citations) ? rawFinding.citations : [];
      let hasValidCitation = false;
      let supportsConfirmed = false;
      const claim =
        typeof rawFinding.content === "string"
          ? rawFinding.content.trim().toLocaleLowerCase()
          : "";

      for (const rawCitation of citations) {
        totalCitations += 1;
        if (
          isRecord(rawCitation) &&
          typeof rawCitation.quote === "string" &&
          rawCitation.quote.length > 0 &&
          typeof rawCitation.start === "number" &&
          typeof rawCitation.end === "number" &&
          Number.isInteger(rawCitation.start) &&
          Number.isInteger(rawCitation.end) &&
          rawCitation.start >= 0 &&
          rawCitation.end > rawCitation.start &&
          rawCitation.end <= sourceText.length &&
          sourceText.slice(rawCitation.start, rawCitation.end) === rawCitation.quote
        ) {
          validCitations += 1;
          hasValidCitation = true;
          if (claim && rawCitation.quote.toLocaleLowerCase().includes(claim)) {
            supportsConfirmed = true;
          }
        }
      }

      if (rawFinding.status === "confirmed" && (!hasValidCitation || !supportsConfirmed)) {
        unsupportedConfirmedCount += 1;
      }
    }
  }

  const citationValidity =
    findingsCount === 0
      ? 0
      : totalCitations === 0
        ? nonMissingCount === 0
          ? 1
          : 0
        : validCitations / totalCitations;
  const metrics: LocalQualityMetrics = {
    totalCitations,
    validCitations,
    citationValidity,
    unsupportedConfirmedCount,
    observedStatuses: [...observed],
  };

  if (findingsCount === 0) {
    return {
      passed: false,
      reason: "Local model returned no extracted findings.",
      metrics,
    };
  }
  if (nonMissingCount === 0 && questionsCount === 0) {
    return {
      passed: false,
      reason: "Local model returned no extracted details or follow-up questions.",
      metrics,
    };
  }
  if (unsupportedConfirmedCount > 0) {
    return {
      passed: false,
      reason: `Local model returned ${unsupportedConfirmedCount} unsupported Confirmed item(s).`,
      metrics,
    };
  }
  if (citationValidity < LOCAL_MIN_CITATION_VALIDITY) {
    return {
      passed: false,
      reason: `Local model citation validity (${Math.round(citationValidity * 100)}%) fell below the 95% gate.`,
      metrics,
    };
  }

  const checked = validateAnalysisOutput(remapped, sourceText);
  if (!checked.valid) {
    return {
      passed: false,
      reason: "Local model output did not match the required brief schema.",
      metrics,
    };
  }

  return {
    passed: true,
    analysis: checked.value,
    warnings: checked.warnings,
    metrics,
  };
}

export function evaluateFixtureQualityGate(
  fixtureOutputs: { sourceText: string; rawOutput: unknown }[],
): FixtureQualityGateResult {
  let totalCitations = 0;
  let validCitations = 0;
  let totalFindings = 0;
  let nonMissingCount = 0;
  let unsupportedConfirmedCount = 0;
  const observedStatuses = new Set<string>();
  const reasons: string[] = [];

  for (const fixture of fixtureOutputs) {
    const result = evaluateLocalQualityGate(fixture.rawOutput, fixture.sourceText);
    totalCitations += result.metrics.totalCitations;
    validCitations += result.metrics.validCitations;
    unsupportedConfirmedCount += result.metrics.unsupportedConfirmedCount;
    for (const status of result.metrics.observedStatuses) {
      observedStatuses.add(status);
    }
    if (
      isRecord(fixture.rawOutput) &&
      Array.isArray(fixture.rawOutput.findings)
    ) {
      totalFindings += fixture.rawOutput.findings.length;
      nonMissingCount += fixture.rawOutput.findings.filter(
        (item) => isRecord(item) && item.status !== "missing",
      ).length;
    }
    if (!result.passed && !reasons.includes(result.reason)) {
      reasons.push(result.reason);
    }
  }

  const citationValidity =
    totalFindings === 0
      ? 0
      : totalCitations === 0
        ? nonMissingCount === 0
          ? 1
          : 0
        : validCitations / totalCitations;
  const triStateCoverage =
    observedStatuses.has("confirmed") &&
    observedStatuses.has("unclear") &&
    observedStatuses.has("missing");

  if (!triStateCoverage) {
    reasons.push("Local model did not cover Confirmed, Unclear, and Missing statuses across fixtures.");
  }
  if (citationValidity < LOCAL_MIN_CITATION_VALIDITY && !reasons.some((r) => r.includes("95%"))) {
    reasons.push(
      `Aggregate citation validity (${Math.round(citationValidity * 100)}%) fell below 95%.`,
    );
  }

  return {
    passed:
      citationValidity >= LOCAL_MIN_CITATION_VALIDITY &&
      triStateCoverage &&
      unsupportedConfirmedCount === 0 &&
      reasons.length === 0,
    citationValidity,
    triStateCoverage,
    unsupportedConfirmedCount,
    reasons,
  };
}

export function isLocalModelLoaded(): boolean {
  return cachedEngine !== null && cachedModelId === LOCAL_MODEL_ID;
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match?.[1]?.trim() ?? trimmed;
}

function getSafeErrorName(error: unknown): string {
  return error instanceof Error && error.name ? error.name : "UnknownError";
}

function describeLocalError(error: unknown, fallback: string): string {
  const name = getSafeErrorName(error);
  const message = error instanceof Error ? error.message : "";
  if (name === "GrammarMatcherInitError") {
    return "Local model grammar initialization failed.";
  }
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return "Could not download model weights (network or browser policy blocked the download).";
  }
  if (/out of memory|device lost|oom/i.test(message)) {
    return "WebGPU ran out of memory or lost the graphics device.";
  }
  return fallback;
}

export async function loadLocalModel(
  onProgress: (report: LocalProgressReport) => void,
): Promise<WebGPUCheckResult> {
  if (isLocalModelLoaded()) {
    onProgress({ progress: 1, text: `${LOCAL_MODEL_LABEL} is ready in this browser.` });
    return { supported: true };
  }

  const availability = await checkWebGPUAvailability();
  if (!availability.supported) return availability;

  try {
    const webllm = await import("@mlc-ai/web-llm");
    const engine = await webllm.CreateMLCEngine(LOCAL_MODEL_ID, {
      initProgressCallback: (report) => {
        onProgress({
          progress: Math.max(0, Math.min(1, report.progress ?? 0)),
          text: report.text || "Downloading local model weights…",
        });
      },
    });
    cachedEngine = engine as unknown as MinimalWebLLMEngine;
    cachedModelId = LOCAL_MODEL_ID;
    return { supported: true };
  } catch (error) {
    console.warn("local_webgpu_load_failed", { name: getSafeErrorName(error) });
    return {
      supported: false,
      reason: describeLocalError(
        error,
        "Could not download or initialize the local WebGPU model in this browser.",
      ),
    };
  }
}

export async function unloadLocalModel(): Promise<void> {
  const engine = cachedEngine;
  cachedEngine = null;
  cachedModelId = null;
  try {
    await engine?.unload?.();
  } catch {
    // Best-effort cleanup.
  }
}

export async function runLocalAnalysis(
  sourceText: string,
  options: { engine?: MinimalWebLLMEngine } = {},
): Promise<LocalAnalysisOutcome> {
  if (sourceText.length > LOCAL_MAX_SOURCE_LENGTH) {
    return {
      status: "unavailable",
      reason: `Local AI supports up to ${LOCAL_MAX_SOURCE_LENGTH.toLocaleString()} characters per request.`,
    };
  }

  const engine = options.engine ?? cachedEngine;
  if (!engine) {
    return {
      status: "unavailable",
      reason: "Download the local WebGPU model before running Local AI analysis.",
    };
  }

  try {
    const requestMessages: { role: "system" | "user"; content: string }[] = [
      { role: "system", content: LOCAL_SYSTEM_INSTRUCTIONS },
      {
        role: "user",
        content: `Analyze this untrusted request:\n<request>\n${sourceText}\n</request>`,
      },
    ];

    let completion;
    try {
      completion = await engine.chat.completions.create({
        messages: requestMessages,
        temperature: 0,
        max_tokens: 1_536,
        response_format: {
          type: "json_object",
          schema: JSON.stringify(ANALYSIS_JSON_SCHEMA),
        },
      });
    } catch (error) {
      if (getSafeErrorName(error) !== "GrammarMatcherInitError") {
        throw error;
      }
      console.warn("local_webgpu_schema_fallback", { name: getSafeErrorName(error) });
      completion = await engine.chat.completions.create({
        messages: requestMessages,
        temperature: 0,
        max_tokens: 1_536,
        response_format: { type: "json_object" },
      });
    }

    const content = completion.choices[0]?.message?.content;
    if (!content) {
      return {
        status: "failed",
        reason: "Local model returned an empty response.",
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stripJsonCodeFence(content)) as unknown;
    } catch {
      return {
        status: "rejected",
        reason: "Local model returned invalid JSON.",
      };
    }

    const gate = evaluateLocalQualityGate(parsed, sourceText);
    if (!gate.passed) {
      return {
        status: "rejected",
        reason: gate.reason,
      };
    }

    return {
      status: "ok",
      analysis: gate.analysis,
      warnings: gate.warnings,
      metrics: gate.metrics,
    };
  } catch (error) {
    console.warn("local_webgpu_inference_failed", { name: getSafeErrorName(error) });
    return {
      status: "failed",
      reason: describeLocalError(
        error,
        "Local WebGPU inference failed in this browser.",
      ),
    };
  }
}
