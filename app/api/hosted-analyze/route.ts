import { analyzeDeterministically } from "../../../lib/analysis/deterministic";
import { readJsonBody } from "../../../lib/analysis/request-body";
import {
  validateAnalysisInput,
  validateAnalysisOutput,
} from "../../../lib/analysis/validation";
import { remapProviderCitations, identityTextSegment } from "../../../lib/providers/citations";
import {
  isHostedProviderConfigured,
  runHostedProvider,
  type HostedProvider,
  HostedProviderError,
} from "../../../lib/providers/hosted";
import type { UnchangedTextSegment } from "../../../lib/pii/hosted-redaction";
import { redactHostedText } from "../../../lib/pii/hosted-redaction";
import { privateJson } from "../../../lib/supabase/api-response";
import { recordHostedAIUsage, reserveHostedAIRequest } from "../../../lib/supabase/hosted-quota";
import { isSameOriginRequest } from "../../../lib/supabase/request-security";

const MAX_HOSTED_SOURCE_LENGTH = 20_000;
const MAX_REQUEST_BYTES = MAX_HOSTED_SOURCE_LENGTH * 6 + 4_096;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHostedProvider(value: string): value is HostedProvider {
  return value === "gemini";
}

function deterministicFallback(sourceText: string, notice: string) {
  const checked = validateAnalysisOutput(
    analyzeDeterministically(sourceText),
    sourceText,
  );
  if (!checked.valid) {
    console.error("deterministic_analysis_output_invalid", {
      message: checked.message,
    });
    return privateJson(
      { error: "The request could not be analyzed safely. Please try again." },
      { status: 500 },
    );
  }
  return privateJson({
    analysis: checked.value,
    warnings: checked.warnings,
    mode: "deterministic-fallback",
    notice,
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return privateJson(
      { error: "Cross-origin Hosted AI requests are not allowed." },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_REQUEST_BYTES);
  } catch (error) {
    if (error instanceof RangeError && error.message === "request_too_large") {
      return privateJson({ error: "The request is too large for Hosted AI." }, { status: 413 });
    }
    return privateJson({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (
    !isRecord(body) ||
    Object.keys(body).some(
      (key) =>
        !["sourceText", "provider", "hostedConsent", "unredactedConsent"].includes(key),
    ) ||
    typeof body.provider !== "string" ||
    !isHostedProvider(body.provider) ||
    typeof body.hostedConsent !== "boolean" ||
    typeof body.unredactedConsent !== "boolean"
  ) {
    return privateJson(
      { error: "Choose a provider and provide valid consent settings." },
      { status: 400 },
    );
  }

  const provider = body.provider;
  if (!body.hostedConsent) {
    return privateJson(
      { error: "Explicit consent is required before sending text to a hosted provider." },
      { status: 403 },
    );
  }

  const input = validateAnalysisInput({ sourceText: body.sourceText });
  if (!input.valid) {
    return privateJson({ error: input.message }, { status: 400 });
  }
  if (input.sourceText.length > MAX_HOSTED_SOURCE_LENGTH) {
    return privateJson(
      { error: `Hosted AI requests must be ${MAX_HOSTED_SOURCE_LENGTH.toLocaleString()} characters or fewer.` },
      { status: 413 },
    );
  }

  if (!isHostedProviderConfigured(provider)) {
    return deterministicFallback(
      input.sourceText,
      "Google Gemini is not configured. No text was sent to it; deterministic analysis was used.",
    );
  }

  const redaction = redactHostedText(input.sourceText);
  let providerText: string;
  let unchangedSegments: UnchangedTextSegment[];
  let disclosure: "redacted" | "unredacted";

  if (redaction.status === "scanner-unavailable") {
    if (!body.unredactedConsent) {
      return privateJson(
        {
          error: "The privacy scanner is unavailable. Additional explicit consent is required before sending this request without PII redaction.",
          requiresAdditionalConsent: true,
        },
        { status: 428 },
      );
    }
    providerText = input.sourceText;
    unchangedSegments = identityTextSegment(input.sourceText.length);
    disclosure = "unredacted";
  } else {
    providerText = redaction.text;
    unchangedSegments = redaction.unchangedSegments;
    disclosure = "redacted";
  }

  const reservation = await reserveHostedAIRequest(request);
  if (reservation === "limited") {
    return deterministicFallback(
      input.sourceText,
      "Hosted AI usage limits have been reached for now. No hosted request was made; deterministic analysis was used.",
    );
  }
  if (reservation === "unavailable") {
    return deterministicFallback(
      input.sourceText,
      "Hosted AI is temporarily unavailable because its shared usage controls are not configured. No text was sent to a provider; deterministic analysis was used.",
    );
  }

  try {
    const result = await runHostedProvider(provider, providerText);
    if (result.usage) {
      await recordHostedAIUsage(
        request,
        result.usage.inputTokens,
        result.usage.outputTokens,
      );
    }
    const mappedOutput = remapProviderCitations(
      result.output,
      providerText,
      unchangedSegments,
    );
    const checked = validateAnalysisOutput(mappedOutput, input.sourceText);
    if (!checked.valid) {
      console.warn("hosted_analysis_output_rejected", {
        provider,
        message: checked.message,
      });
      return deterministicFallback(
        input.sourceText,
        "The consented request was sent to Google Gemini, but its result could not be validated. Deterministic analysis was used.",
      );
    }
    return privateJson({
      analysis: checked.value,
      warnings: checked.warnings,
      mode: "hosted",
      provider,
      disclosure,
      redactionDisclosure: disclosure === "redacted" ? "best-effort" : null,
    });
  } catch (error) {
    const code =
      error instanceof HostedProviderError ? error.code : "request_failed";
    console.warn("hosted_provider_failed", { provider, code });
    if (error instanceof HostedProviderError && error.usage) {
      await recordHostedAIUsage(
        request,
        error.usage.inputTokens,
        error.usage.outputTokens,
      );
    }
    const fallbackNotice =
      code === "missing_api_key"
        ? "Google Gemini is not configured. No text was sent to it; deterministic analysis was used."
        : code === "rate_limited"
          ? "Google Gemini rate-limited this request. Deterministic analysis was used."
          : "The consented request may have reached Google Gemini, but no usable result was returned. Deterministic analysis was used.";
    return deterministicFallback(input.sourceText, fallbackNotice);
  }
}
