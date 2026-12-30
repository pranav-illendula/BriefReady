import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  HSTS_HEADER_VALUE,
  isLoopbackHostname,
  shouldEnableHttpsHardening,
} from "./headers";

describe("security headers helper", () => {
  it("builds a compatible production CSP without unrestricted unsafe-eval or broad wildcards", () => {
    const csp = buildContentSecurityPolicy({
      supabaseUrl: "https://example-project.supabase.co/rest/v1",
      isDev: false,
      upgradeInsecureRequests: false,
    });

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' blob: data:");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("https://example-project.supabase.co");
    expect(csp).toContain("https://huggingface.co");
    expect(csp).toContain("https://*.huggingface.co");
    expect(csp).toContain("https://*.hf.co");
    expect(csp).toContain("https://raw.githubusercontent.com");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("child-src 'self' blob:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("*.supabase.co");
    expect(csp).not.toContain("generativelanguage.googleapis.com");
  });

  it("includes unsafe-eval only in development and upgrade-insecure-requests only when requested", () => {
    const devCsp = buildContentSecurityPolicy({ isDev: true });
    expect(devCsp).toContain("'unsafe-eval'");

    const prodHttpsCsp = buildContentSecurityPolicy({
      isDev: false,
      upgradeInsecureRequests: true,
    });
    expect(prodHttpsCsp).not.toContain("'unsafe-eval'");
    expect(prodHttpsCsp).toContain("upgrade-insecure-requests");
  });

  it("omits malformed Supabase URLs cleanly", () => {
    const csp = buildContentSecurityPolicy({
      supabaseUrl: "not-a-valid-url",
      isDev: false,
    });
    expect(csp).not.toContain("not-a-valid-url");
  });

  it("enables HSTS only for non-loopback production HTTPS requests without includeSubDomains or preload", () => {
    expect(HSTS_HEADER_VALUE).toBe("max-age=31536000");
    expect(HSTS_HEADER_VALUE).not.toContain("includeSubDomains");
    expect(HSTS_HEADER_VALUE).not.toContain("preload");

    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("briefready.example")).toBe(false);

    // Production + HTTPS -> HSTS enabled
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "http:",
        forwardedProto: "https",
        hostname: "briefready.example",
      }),
    ).toBe(true);
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "http:",
        forwardedProto: " HTTPS ",
        hostname: "briefready.example",
      }),
    ).toBe(true);
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        protocol: "https:",
        forwardedProto: null,
        hostname: "briefready.example",
      }),
    ).toBe(true);

    // Preview + HTTPS -> HSTS absent
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "preview",
        protocol: "http:",
        forwardedProto: "https",
        hostname: "briefready-preview.vercel.app",
      }),
    ).toBe(false);

    // Development -> HSTS absent
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "development",
        vercelEnv: "development",
        protocol: "https:",
        forwardedProto: "https",
        hostname: "briefready.example",
      }),
    ).toBe(false);

    // Localhost HTTP -> HSTS absent
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        protocol: "http:",
        forwardedProto: null,
        hostname: "localhost",
      }),
    ).toBe(false);

    // Multi-value forwarded protocol header -> rejected
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "http:",
        forwardedProto: "https, http",
        hostname: "briefready.example",
      }),
    ).toBe(false);
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "https:",
        forwardedProto: "https, https",
        hostname: "briefready.example",
      }),
    ).toBe(false);

    // Spoofed forwarded headers on localhost -> HSTS absent
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "http:",
        forwardedProto: "https",
        hostname: "localhost",
      }),
    ).toBe(false);
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "http:",
        forwardedProto: "https",
        hostname: "127.0.0.1",
      }),
    ).toBe(false);

    // Plain HTTP on production hostname -> HSTS absent
    expect(
      shouldEnableHttpsHardening({
        nodeEnv: "production",
        vercelEnv: "production",
        protocol: "http:",
        forwardedProto: "http",
        hostname: "briefready.example",
      }),
    ).toBe(false);
  });
});
