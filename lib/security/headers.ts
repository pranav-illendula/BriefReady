const WEBLLM_CONNECT_ORIGINS = [
  "https://huggingface.co",
  "https://*.huggingface.co",
  "https://*.hf.co",
  "https://raw.githubusercontent.com",
] as const;

export const HSTS_HEADER_VALUE = "max-age=31536000";

export const STATIC_SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
] as const;

function parseSupabaseOrigin(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1"
  );
}

export function shouldEnableHttpsHardening(input: {
  nodeEnv?: string;
  vercelEnv?: string;
  protocol?: string;
  forwardedProto?: string | null;
  hostname: string;
}): boolean {
  if (input.nodeEnv !== "production") return false;
  if (input.vercelEnv !== undefined && input.vercelEnv !== "production") {
    return false;
  }
  if (isLoopbackHostname(input.hostname)) return false;

  const trimmedProto = input.forwardedProto?.trim().toLowerCase();
  const isHttps =
    trimmedProto === "https" ||
    (!trimmedProto && input.protocol === "https:");

  return isHttps;
}

export function buildContentSecurityPolicy(
  options: {
    supabaseUrl?: string;
    isDev?: boolean;
    upgradeInsecureRequests?: boolean;
  } = {},
): string {
  const isDev = options.isDev ?? process.env.NODE_ENV === "development";
  const supabaseOrigin = parseSupabaseOrigin(
    options.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL,
  );

  // Static prerendering with cacheComponents/partialPrefetching and the
  // pre-hydration theme script require 'unsafe-inline' unless dynamic nonces
  // are adopted. 'wasm-unsafe-eval' is scoped strictly to WebAssembly
  // compilation for optional in-browser WebLLM inference.
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    "'wasm-unsafe-eval'",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ];

  const connectSrc = [
    "'self'",
    ...(supabaseOrigin ? [supabaseOrigin] : []),
    ...WEBLLM_CONNECT_ORIGINS,
  ];

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src ${connectSrc.join(" ")}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(options.upgradeInsecureRequests ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

export function getBaseSecurityHeaders(options: {
  supabaseUrl?: string;
  isDev?: boolean;
} = {}): { key: string; value: string }[] {
  return [
    ...STATIC_SECURITY_HEADERS.map((header) => ({ ...header })),
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy({
        supabaseUrl: options.supabaseUrl,
        isDev: options.isDev,
        upgradeInsecureRequests: false,
      }),
    },
  ];
}
