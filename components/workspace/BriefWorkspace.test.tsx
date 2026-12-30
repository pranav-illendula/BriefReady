import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BriefWorkspace } from "./BriefWorkspace";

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

  it("clearly reports that analysis is not connected instead of implying success", async () => {
    render(<BriefWorkspace />);

    fireEvent.change(screen.getByLabelText("Paste a project request"), {
      target: { value: "Build a website." },
    });
    fireEvent.click(screen.getByRole("button", { name: /review request/i }));

    expect(screen.getByRole("button", { name: /preparing/i })).toBeInTheDocument();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The analysis service is not connected yet.",
      ),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "No text was processed or saved.",
    );
  });

  it("warns guest users that an unsaved draft is temporary", () => {
    render(<BriefWorkspace />);

    fireEvent.click(screen.getByRole("button", { name: "Save brief" }));

    expect(screen.getByRole("status")).toHaveTextContent(
      "This draft is temporary and will be lost when you close the site.",
    );
  });

  it("renders the authenticated workspace identity state", () => {
    render(<BriefWorkspace currentUser={{ displayName: "Pranav Illendula" }} />);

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
