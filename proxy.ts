import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./lib/supabase/database.types";
import { getSupabaseConfig } from "./lib/supabase/config";
import {
  buildContentSecurityPolicy,
  HSTS_HEADER_VALUE,
  shouldEnableHttpsHardening,
  STATIC_SECURITY_HEADERS,
} from "./lib/security/headers";

function applySecurityHeaders(request: NextRequest, response: NextResponse) {
  const rawHost = request.headers.get("host")?.trim();
  let hostname = request.nextUrl.hostname;
  if (rawHost) {
    try {
      hostname = new URL(`http://${rawHost}`).hostname;
    } catch {
      hostname = request.nextUrl.hostname;
    }
  }
  const enableHttpsHardening = shouldEnableHttpsHardening({
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    protocol: request.nextUrl.protocol,
    forwardedProto: request.headers.get("x-forwarded-proto"),
    hostname,
  });

  for (const header of STATIC_SECURITY_HEADERS) {
    response.headers.set(header.key, header.value);
  }
  response.headers.set(
    "Content-Security-Policy",
    buildContentSecurityPolicy({
      upgradeInsecureRequests: enableHttpsHardening,
    }),
  );
  if (enableHttpsHardening) {
    response.headers.set("Strict-Transport-Security", HSTS_HEADER_VALUE);
  } else {
    response.headers.delete("Strict-Transport-Security");
  }
  return response;
}

export async function proxy(request: NextRequest) {
  const config = getSupabaseConfig();
  if (config.status !== "ready") {
    return applySecurityHeaders(request, NextResponse.next({ request }));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  await supabase.auth.getClaims();
  return applySecurityHeaders(request, response);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
