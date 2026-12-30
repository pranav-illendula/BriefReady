import { analyzeDeterministically } from "../../../lib/analysis/deterministic";
import {
  MAX_ANALYSIS_SOURCE_LENGTH,
  validateAnalysisInput,
  validateAnalysisOutput,
} from "../../../lib/analysis/validation";
import { privateJson } from "../../../lib/supabase/api-response";

const MAX_REQUEST_BYTES = MAX_ANALYSIS_SOURCE_LENGTH * 6 + 1_024;

async function readJsonBody(request: Request): Promise<unknown> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_REQUEST_BYTES) {
    throw new RangeError("request_too_large");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("empty_request_body");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_REQUEST_BYTES) {
      await reader.cancel();
      throw new RangeError("request_too_large");
    }
    chunks.push(value);
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as unknown;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await readJsonBody(request);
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
