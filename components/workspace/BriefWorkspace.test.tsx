import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BriefWorkspace } from "./BriefWorkspace";
import { POST as analyzeRequest } from "../../app/api/analyze/route";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("BriefWorkspace", () => {
  it("loads an explicitly labeled illustrative review from the fixture", () => {
    render(<BriefWorkspace />);

    fireEvent.click(screen.getByRole("button", { name: /load example/i }));

    expect(screen.getByLabelText("Paste a project request")).toHaveValue(
      "Build a modern website quickly.",
    );
    expect(
      screen.getByText("Sample display only — this is not generated analysis."),
    ).toBeInTheDocument();
    expect(screen.getByText("Create a website")).toBeInTheDocument();
    expect(screen.getAllByRole("blockquote")[1]).toHaveTextContent("modern");
  });

  it("runs deterministic analysis and displays source-backed results", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) =>
      analyzeRequest(
        new Request("http://localhost/api/analyze", init),
      ),
    );
    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a modern website quickly." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "deterministic" },
    });
    fireEvent.click(screen.getByRole("button", { name: /review request/i }));

    expect(
      await screen.findByText(
        "Deterministic analysis · no hosted AI provider was used.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("website")).toBeInTheDocument();
    expect(screen.getByText("modern")).toBeInTheDocument();
    expect(screen.getByText("Missing details")).toBeInTheDocument();
    expect(
      screen.getByText("What do you mean by “modern” in this request?"),
    ).toBeInTheDocument();
  });

  it("explains the temporary OAuth save handoff before guest sign-in", () => {
    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a website." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save brief" }));

    expect(screen.getByRole("dialog")).toHaveTextContent(
      "held in this browser session for up to 10 minutes",
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "After you finish Google sign-in, this approved request will be uploaded",
    );
    expect(screen.getByRole("link", { name: "Skip to workspace" })).toHaveAttribute(
      "href",
      "#main-content",
    );
    expect(screen.getByRole("article", { name: "Brief review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close save dialog" })).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders the authenticated workspace identity state", () => {
    render(
      <BriefWorkspace
        initialUser={{ id: "user-1", displayName: "Pranav Illendula" }}
      />,
    );

    expect(screen.getByText("Pranav Illendula")).toBeInTheDocument();
    expect(screen.queryByText("Guest session")).not.toBeInTheDocument();
  });

  it("rejects empty and whitespace-only requests with accessible inline feedback and no API call", () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    render(<BriefWorkspace />);

    const textarea = screen.getByLabelText("Paste a project request");
    expect(textarea).toHaveAttribute("id", "project-request");
    expect(textarea).toHaveAttribute("name", "projectRequest");

    // Empty input
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));
    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("Please enter a brief before analyzing.");
    expect(error).toHaveAttribute("id", "project-request-error");
    expect(error).toHaveAttribute("aria-live", "polite");
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea).toHaveAttribute("aria-describedby", "project-request-error");
    expect(textarea).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();

    // User enters whitespace-only input (spaces, tabs, newlines) -> still invalid
    fireEvent.change(textarea, { target: { value: "   \t\n  " } });
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter a brief before analyzing.",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    // Form reset via Clear button clears the validation message
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(
      screen.queryByText("Please enter a brief before analyzing."),
    ).not.toBeInTheDocument();
    expect(textarea).toHaveAttribute("aria-invalid", "false");

    // Trigger again, then enter valid text -> validation message disappears
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter a brief before analyzing.",
    );
    fireEvent.change(textarea, { target: { value: "Build a website." } });
    expect(
      screen.queryByText("Please enter a brief before analyzing."),
    ).not.toBeInTheDocument();
    expect(textarea).toHaveAttribute("aria-invalid", "false");
    expect(textarea).not.toHaveAttribute("aria-describedby");
  });

  it("assigns unique id and name attributes to workspace form fields", () => {
    const { container } = render(<BriefWorkspace />);

    const assertUniqueIdsAndNames = () => {
      const fields = container.querySelectorAll("input, textarea, select");
      const seenIds = new Set<string>();
      for (const field of fields) {
        const id = field.getAttribute("id");
        const name = field.getAttribute("name");
        expect(Boolean(id?.trim() || name?.trim())).toBe(true);
        if (id) {
          expect(seenIds.has(id)).toBe(false);
          seenIds.add(id);
        }
      }
    };

    assertUniqueIdsAndNames();
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "deterministic" },
    });
    assertUniqueIdsAndNames();
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "local" },
    });
    assertUniqueIdsAndNames();
  });

  it("defaults to Hosted AI (Gemini), requires consent before sending, and excludes OpenAI", () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    render(<BriefWorkspace />);

    expect(screen.getByLabelText("Analysis method")).toHaveValue("gemini");
    expect(
      screen.queryByRole("option", { name: /openai/i }),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a website." },
    });
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Confirm that you want to send this request to Google Gemini",
    );
  });

  it("toggles between dark and light themes and exposes standalone guest sign-in without a brief", () => {
    window.localStorage.clear();
    render(<BriefWorkspace />);

    // Standalone Sign in button is available with an empty textarea.
    const signInButton = screen.getByRole("button", { name: "Sign in" });
    expect(signInButton).toBeInTheDocument();
    expect(screen.getByLabelText("Paste a project request")).toHaveValue("");

    expect(document.documentElement.dataset.theme).toBe("light");

    const toggle = screen.getByRole("button", { name: "Switch to dark mode" });
    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("briefready:theme")).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("briefready:theme")).toBe("light");
  });

  it("requires opt-in consent for Local AI and falls back in-browser with zero fetch calls when WebGPU is unavailable", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a modern website quickly." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "local" },
    });
    expect(
      screen.getByText(/processing speed depends on your device's hardware/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/automatically fall back to in-browser deterministic analysis/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /review with local ai/i }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Confirm the opt-in browser model download before using Local AI.",
    );

    fireEvent.click(
      screen.getByRole("checkbox", { name: /opt in to downloading/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: /review with local ai/i }));

    expect(
      await screen.findByText(/no request text was sent to any server/i),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("website")).toBeInTheDocument();
  });

  it("asks for separate consent before an unredacted provider pass-through", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "Additional consent required.",
            requiresAdditionalConsent: true,
          }),
          { status: 428, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            analysis: { findings: [], questions: [] },
            mode: "hosted",
            provider: "gemini",
            disclosure: "unredacted",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a website." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "gemini" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /I consent to sending this request to Google Gemini/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));

    const unredactedConsent = await screen.findByRole("checkbox", {
      name: /original, unredacted request/i,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(unredactedConsent);
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondRequest = fetchMock.mock.calls[1][1];
    expect(JSON.parse(String(secondRequest?.body))).toMatchObject({
      provider: "gemini",
      hostedConsent: true,
      unredactedConsent: true,
    });
    expect(
      await screen.findByText(
        "Unredacted request sent to Google Gemini with your additional consent.",
      ),
    ).toBeInTheDocument();
  });

  it("lets users edit, add, and remove findings while keeping citations and missing fields in copy/export", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) =>
      analyzeRequest(new Request("http://localhost/api/analyze", init)),
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const createObjectURL = vi.fn(() => "blob:briefready-test");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a modern website quickly." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "deterministic" },
    });
    fireEvent.click(screen.getByRole("button", { name: /review request/i }));
    await screen.findByText("Deterministic analysis · no hosted AI provider was used.");

    // Edit the Confirmed Deliverable finding while keeping its citation intact.
    fireEvent.click(screen.getByRole("button", { name: "Edit finding: Deliverable" }));
    fireEvent.change(screen.getByLabelText("Detail"), {
      target: { value: "Marketing website (reviewed)" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Marketing website (reviewed)")).toBeInTheDocument();
    expect(screen.getByText("Edited")).toBeInTheDocument();

    // Add a custom Missing finding and remove Target audience.
    fireEvent.click(screen.getByRole("button", { name: "+ Add finding" }));
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "Budget" },
    });
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "missing" },
    });
    fireEvent.change(screen.getByLabelText("Detail"), {
      target: { value: "No budget range provided." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add finding" }));
    expect(screen.getByText("No budget range provided.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove finding: Target audience" }));
    expect(screen.queryByText("No target audience is specified.")).not.toBeInTheDocument();

    // Reprioritize and edit a question, and add a new high-priority question.
    fireEvent.click(screen.getByRole("button", { name: "+ Add question" }));
    fireEvent.change(screen.getByLabelText("Priority"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Question"), {
      target: { value: "What is the approved budget range?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));

    // Copy brief and inspect exported plain text.
    fireEvent.change(screen.getByLabelText("Brief title"), {
      target: { value: "Acme Website Refresh" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy brief" }));
    expect(await screen.findByText("Brief copied to clipboard.")).toBeInTheDocument();
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain("BRIEFREADY — Acme Website Refresh");
    expect(copied).toContain("- [Deliverable] Marketing website (reviewed) (edited)");
    expect(copied).toContain('Source [15-22]: "website"');
    expect(copied).toContain("MISSING / UNRESOLVED FIELDS");
    expect(copied).toContain("- [Budget] No budget range provided. (added)");
    expect(copied).not.toContain("No target audience is specified.");
    expect(copied).toContain(
      "[P1 · High priority (P1)] What is the approved budget range? (added)",
    );

    // Export .txt creates and cleans up an object URL.
    fireEvent.click(screen.getByRole("button", { name: "Export .txt" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:briefready-test");
    expect(screen.getByText("Exported briefready-acme-website-refresh.txt.")).toBeInTheDocument();

    // Reset edits restores the original analysis output.
    fireEvent.click(screen.getByRole("button", { name: "Reset edits" }));
    expect(screen.getByText("No target audience is specified.")).toBeInTheDocument();
    expect(screen.queryByText("Marketing website (reviewed)")).not.toBeInTheDocument();
    expect(screen.queryByText("No budget range provided.")).not.toBeInTheDocument();
  });

  it("shows a fallback error if clipboard copy fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) =>
      analyzeRequest(new Request("http://localhost/api/analyze", init)),
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });

    render(<BriefWorkspace />);
    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a website." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "deterministic" },
    });
    fireEvent.click(screen.getByRole("button", { name: /review request/i }));
    await screen.findByText("Deterministic analysis · no hosted AI provider was used.");

    fireEvent.click(screen.getByRole("button", { name: "Copy brief" }));
    expect(
      await screen.findByText("Could not copy to clipboard. Use Export .txt instead."),
    ).toBeInTheDocument();
  });

  it("saves edited findings, questions, and title and restores the complete review when reopening a saved brief", async () => {
    const savedBriefId = "d6f4ec78-2db3-4c50-9bb6-82442752f62a";
    let savedPayload: Record<string, unknown> | null = null;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/analyze") {
        return analyzeRequest(new Request("http://localhost/api/analyze", init));
      }
      if (url === "/api/briefs" && init?.method === "POST") {
        savedPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              brief: {
                id: savedBriefId,
                title: savedPayload.title,
                created_at: "2026-12-30T00:00:00Z",
                updated_at: "2026-12-30T00:00:00Z",
              },
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url === "/api/briefs") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              briefs: [
                {
                  id: savedBriefId,
                  title: "Acme Edited Brief",
                  created_at: "2026-12-30T00:00:00Z",
                  updated_at: "2026-12-30T00:00:00Z",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url === `/api/briefs/${savedBriefId}`) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              brief: {
                id: savedBriefId,
                title: savedPayload?.title ?? "Acme Edited Brief",
                source_text: savedPayload?.sourceText ?? "Build a modern website quickly.",
                created_at: "2026-12-30T00:00:00Z",
                updated_at: "2026-12-30T00:00:00Z",
              },
              analysis: savedPayload?.analysis ?? null,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    render(
      <BriefWorkspace
        initialUser={{ id: "user-1", displayName: "Pranav Illendula" }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a modern website quickly." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "deterministic" },
    });
    fireEvent.click(screen.getByRole("button", { name: /review request/i }));
    await screen.findByText("Deterministic analysis · no hosted AI provider was used.");

    // Edit title, finding, and add a question before saving.
    fireEvent.change(screen.getByLabelText("Brief title"), {
      target: { value: "Acme Edited Brief" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit finding: Deliverable" }));
    fireEvent.change(screen.getByLabelText("Detail"), {
      target: { value: "Marketing website (saved)" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Add question" }));
    fireEvent.change(screen.getByLabelText("Question"), {
      target: { value: "What is the approved budget?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));

    fireEvent.click(screen.getByRole("button", { name: "Save brief" }));
    fireEvent.click(screen.getByRole("button", { name: "Save to account" }));

    expect(
      (await screen.findAllByText("Your brief was saved to your account.")).length,
    ).toBeGreaterThan(0);
    expect(savedPayload).not.toBeNull();
    expect(savedPayload).toMatchObject({
      title: "Acme Edited Brief",
      sourceText: "Build a modern website quickly.",
    });
    const savedAnalysis = (savedPayload as unknown as { analysis: { findings: { content: string; citations: { quote: string }[] }[]; questions: { text: string }[] } }).analysis;
    expect(savedAnalysis.findings.some((f) => f.content === "Marketing website (saved)")).toBe(true);
    expect(savedAnalysis.findings[0].citations).toEqual([
      { quote: "website", start: 15, end: 22 },
    ]);
    expect(savedAnalysis.questions.some((q) => q.text === "What is the approved budget?")).toBe(true);

    // Clear the workspace and reopen the saved brief.
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("Marketing website (saved)")).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Acme Edited Brief" }));
    expect(
      await screen.findByText("Saved brief loaded from your account."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Brief title")).toHaveValue("Acme Edited Brief");
    expect(screen.getByText("Marketing website (saved)")).toBeInTheDocument();
    expect(screen.getByText("“website”")).toBeInTheDocument();
    expect(screen.getByText("What is the approved budget?")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/briefs/${savedBriefId}`);
  });
});
