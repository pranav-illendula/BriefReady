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
      "not uploaded until you approve the save",
    );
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

  it("rejects an empty request before attempting analysis", () => {
    render(<BriefWorkspace />);

    fireEvent.click(screen.getByRole("button", { name: /review request/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Paste a project request before starting a review.",
    );
  });

  it("requires provider-specific consent before sending a hosted request", () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a website." },
    });
    fireEvent.change(screen.getByLabelText("Analysis method"), {
      target: { value: "openai" },
    });
    fireEvent.click(screen.getByRole("button", { name: /review with hosted ai/i }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Confirm that you want to send this request to OpenAI",
    );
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
        "Unredacted request sent to Gemini with your additional consent.",
      ),
    ).toBeInTheDocument();
  });
});
