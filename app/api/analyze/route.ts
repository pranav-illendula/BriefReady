import { analyzeDeterministically } from "../../../lib/analysis/deterministic";
import {
  MAX_ANALYSIS_SOURCE_LENGTH,
  validateAnalysisInput,
  validateAnalysisOutput,
} from "../../../lib/analysis/validation";
import { privateJson } from "../../../lib/supabase/api-response";
import { readJsonBody } from "../../../lib/analysis/request-body";

const MAX_REQUEST_BYTES = MAX_ANALYSIS_SOURCE_LENGTH * 6 + 1_024;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_REQUEST_BYTES);
  } catch (error) {
    if (error instanceof RangeError && error.message === "request_too_large") {
      return privateJson(
        { error: "The request is too large to analyze." },
        { status: 413 },
      );
    }
    return privateJson(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const input = validateAnalysisInput(body);
  if (!input.valid) {
    return privateJson(
      { error: input.message },
      { status: 400 },
    );
  }

  const checked = validateAnalysisOutput(
    analyzeDeterministically(input.sourceText),
    input.sourceText,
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

  return privateJson({ analysis: checked.value, warnings: checked.warnings });
}
