import { describe, expect, it } from "vitest";
import { isSameOriginRequest } from "./request-security";

describe("isSameOriginRequest", () => {
  it("allows matching origin only", () => {
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/briefs", {
          method: "POST",
          headers: { Origin: "http://localhost:3000" },
        }),
      ),
    ).toBe(true);
    expect(
      isSameOriginRequest(
        new Request("https://briefready.example/api/briefs", {
          method: "POST",
          headers: { Origin: "https://briefready.example" },
        }),
      ),
    ).toBe(true);
  });

  it("rejects missing, different-host, different-port, or different-scheme origins", () => {
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/briefs", { method: "POST" }),
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/briefs", {
          method: "POST",
          headers: { Origin: "https://evil.example" },
        }),
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/briefs", {
          method: "POST",
          headers: { Origin: "http://localhost:3001" },
        }),
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        new Request("https://briefready.example/api/briefs", {
          method: "POST",
          headers: { Origin: "http://briefready.example" },
        }),
      ),
    ).toBe(false);
  });
});
