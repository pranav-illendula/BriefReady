"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import type { SupabaseConfig } from "./config";

let browserClient: SupabaseClient<Database> | null = null;

export function createSupabaseBrowserClient(
  config: Extract<SupabaseConfig, { status: "ready" }>,
) {
  browserClient ??= createBrowserClient<Database>(config.url, config.publishableKey);
  return browserClient;
}
