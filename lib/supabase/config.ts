export type SupabaseConfig =
  | { status: "missing" }
  | { status: "invalid"; message: string }
  | { status: "ready"; url: string; publishableKey: string };

export function getSupabaseConfig(): SupabaseConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url && !publishableKey) {
    return { status: "missing" };
  }

  if (!url || !publishableKey) {
    return {
      status: "invalid",
      message:
        "Set both NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return {
      status: "invalid",
      message: "NEXT_PUBLIC_SUPABASE_URL must be a valid URL.",
    };
  }

  const isLocalHost =
    parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1";
  if (parsedUrl.protocol !== "https:" && !(isLocalHost && parsedUrl.protocol === "http:")) {
    return {
      status: "invalid",
      message: "Supabase must use HTTPS outside local development.",
    };
  }

  return { status: "ready", url: parsedUrl.origin, publishableKey };
}
