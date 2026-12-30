import { describe, expect, it, vi } from "vitest";
import {
  checkWebGPUAvailability,
  evaluateFixtureQualityGate,
  evaluateLocalQualityGate,
  runLocalAnalysis,
} from "./local-webgpu";

describe("local WebGPU adapter and quality gate", () => {
  it("reports WebGPU unavailable cleanly when navigator.gpu is missing", async () => {
    const result = await checkWebGPUAvailability();
    expect(result.supported).toBe(false);
  });

  it("accepts schema-valid local output with grounded citations and zero unsupported Confirmed items", () => {
    const source = "Build a website by March 31, 2027.";
    const raw = {
      findings: [
        {
          category: "Deliverable",
          content: "website",
          status: "confirmed",
          citations: [{ quote: "website", start: 0, end: 7 }], // slightly off offset, exact unique quote
        },
        {
          category: "Target audience",
          content: "Not specified.",
          status: "missing",
          citations: [],
        },
      ],
      questions: [{ text: "Who is the primary audience?", priority: 2 }],
    };

    const gate = evaluateLocalQualityGate(raw, source);
    expect(gate.passed).toBe(true);
    if (!gate.passed) return;
    expect(gate.metrics.citationValidity).toBe(1);
    expect(gate.metrics.unsupportedConfirmedCount).toBe(0);
    expect(gate.analysis.findings[0].citations).toEqual([
      { quote: "website", start: source.indexOf("website"), end: source.indexOf("website") + 7 },
    ]);
  });

  it("rejects output with unsupported Confirmed claims or below-95% citation validity", () => {
    const source = "Build a website quickly.";
    const unsupportedConfirmed = evaluateLocalQualityGate(
      {
        findings: [
          {
            category: "Deliverable",
            content: "mobile application",
            status: "confirmed",
            citations: [{ quote: "website", start: 8, end: 15 }],
          },
        ],
        questions: [],
      },
      source,
    );
    expect(unsupportedConfirmed.passed).toBe(false);
    if (!unsupportedConfirmed.passed) {
      expect(unsupportedConfirmed.metrics.unsupportedConfirmedCount).toBe(1);
    }

    const lowValidity = evaluateLocalQualityGate(
      {
        findings: [
          {
            category: "Quality",
            content: "unclear speed",
            status: "unclear",
            citations: [
              { quote: "website", start: 8, end: 15 },
              { quote: "hallucinated quote", start: 0, end: 18 },
            ],
          },
        ],
        questions: [],
      },
      source,
    );
    expect(lowValidity.passed).toBe(false);
    if (!lowValidity.passed) {
      expect(lowValidity.metrics.citationValidity).toBe(0.5);
    }
  });

  it("rejects empty findings and missing-only outputs without questions", () => {
    const empty = evaluateLocalQualityGate(
      { findings: [], questions: [] },
      "Build a modern website quickly.",
    );
    expect(empty.passed).toBe(false);
    expect(empty.metrics.citationValidity).toBe(0);
    if (!empty.passed) {
      expect(empty.reason).toContain("no extracted findings");
    }

    const emptyWithQuestions = evaluateLocalQualityGate(
      { findings: [], questions: [{ text: "What are you building?", priority: 1 }] },
      "Build a modern website quickly.",
    );
    expect(emptyWithQuestions.passed).toBe(false);

    const missingWithoutQuestions = evaluateLocalQualityGate(
      {
        findings: [
          {
            category: "Deadline",
            content: "No deadline provided.",
            status: "missing",
            citations: [],
          },
        ],
        questions: [],
      },
      "Build a modern website quickly.",
    );
    expect(missingWithoutQuestions.passed).toBe(false);
    if (!missingWithoutQuestions.passed) {
      expect(missingWithoutQuestions.reason).toContain("no extracted details or follow-up questions");
    }

    const missingWithQuestions = evaluateLocalQualityGate(
      {
        findings: [
          {
            category: "Deadline",
            content: "No deadline provided.",
            status: "missing",
            citations: [],
          },
        ],
        questions: [{ text: "What is the target delivery date?", priority: 1 }],
      },
      "Need help soon.",
    );
    expect(missingWithQuestions.passed).toBe(true);
  });

  it("enforces tri-state coverage and non-empty extraction across representative fixture runs", () => {
    const source = "Build a modern website.";
    const allEmpty = evaluateFixtureQualityGate([
      {
        sourceText: source,
        rawOutput: { findings: [], questions: [] },
      },
    ]);
    expect(allEmpty.passed).toBe(false);
    expect(allEmpty.citationValidity).toBe(0);

    const missingTriState = evaluateFixtureQualityGate([
      {
        sourceText: source,
        rawOutput: {
          findings: [
            {
              category: "Deliverable",
              content: "website",
              status: "confirmed",
              citations: [{ quote: "website", start: 15, end: 22 }],
            },
          ],
          questions: [],
        },
      },
    ]);
    expect(missingTriState.passed).toBe(false);
    expect(missingTriState.triStateCoverage).toBe(false);

    const completeTriState = evaluateFixtureQualityGate([
      {
        sourceText: source,
        rawOutput: {
          findings: [
            {
              category: "Deliverable",
              content: "website",
              status: "confirmed",
              citations: [{ quote: "website", start: 15, end: 22 }],
            },
            {
              category: "Style",
              content: "modern",
              status: "unclear",
              citations: [{ quote: "modern", start: 8, end: 14 }],
            },
            {
              category: "Deadline",
              content: "Not provided.",
              status: "missing",
              citations: [],
            },
          ],
          questions: [],
        },
      },
    ]);
    expect(completeTriState.passed).toBe(true);
    expect(completeTriState.triStateCoverage).toBe(true);
    expect(completeTriState.citationValidity).toBe(1);
    expect(completeTriState.unsupportedConfirmedCount).toBe(0);
  });

  it("runs local inference with zero fetch calls and rejects malformed output", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const mockEngine = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValueOnce({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    findings: [
                      {
                        category: "Deliverable",
                        content: "website",
                        status: "confirmed",
                        citations: [{ quote: "website", start: 8, end: 15 }],
                      },
                    ],
                    questions: [],
                  }),
                },
              },
            ],
          }),
        },
      },
    };

    const ok = await runLocalAnalysis("Build a website.", { engine: mockEngine });
    expect(ok.status).toBe("ok");
    expect(fetchSpy).not.toHaveBeenCalled();

    mockEngine.chat.completions.create.mockResolvedValueOnce({
      choices: [{ message: { content: "not json" } }],
    });
    const rejected = await runLocalAnalysis("Build a website.", { engine: mockEngine });
    expect(rejected.status).toBe("rejected");

    // Empty JSON array output must be rejected so the app falls back cleanly.
    mockEngine.chat.completions.create.mockResolvedValueOnce({
      choices: [{ message: { content: '{"findings":[],"questions":[]}' } }],
    });
    const emptyRejected = await runLocalAnalysis("Build a website.", { engine: mockEngine });
    expect(emptyRejected.status).toBe("rejected");

    // Fenced JSON output and zero-offset unique quote repair succeed locally.
    mockEngine.chat.completions.create.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content:
              '```json\n{"findings":[{"category":"Deliverable","content":"website","status":"confirmed","citations":[{"quote":"website","start":0,"end":0}]}],"questions":[{"text":"What pages do you need?","priority":1}]}\n```',
          },
        },
      ],
    });
    const fencedOk = await runLocalAnalysis("Build a website.", { engine: mockEngine });
    expect(fencedOk.status).toBe("ok");
    if (fencedOk.status === "ok") {
      expect(fencedOk.analysis.findings[0].citations).toEqual([
        { quote: "website", start: 8, end: 15 },
      ]);
    }

    // GrammarMatcherInitError retries once with plain json_object mode (no schema).
    const grammarError = new Error("schema unsupported");
    grammarError.name = "GrammarMatcherInitError";
    mockEngine.chat.completions.create
      .mockRejectedValueOnce(grammarError)
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content:
                '{"findings":[{"category":"Deliverable","content":"website","status":"confirmed","citations":[{"quote":"website","start":8,"end":15}]}],"questions":[{"text":"When do you need it?","priority":1}]}',
            },
          },
        ],
      });
    const retried = await runLocalAnalysis("Build a website.", { engine: mockEngine });
    expect(retried.status).toBe("ok");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
