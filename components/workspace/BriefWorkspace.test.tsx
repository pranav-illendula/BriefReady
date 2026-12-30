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
});
