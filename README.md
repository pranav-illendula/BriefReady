# BriefReady

BriefReady helps freelancers and small teams turn a project request into a reviewable brief. The workspace keeps the original request beside confirmed, unclear, and missing details, with source citations and follow-up questions.

## Current phase

Phase 6 adds optional, opt-in browser WebGPU Local AI alongside deterministic analysis, Gemini-only Hosted AI, inline brief editing/export, light/dark theme toggle, and standalone Google sign-in. The illustrative sample remains separate from generated analysis.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Supabase and Google sign-in

1. Create a Supabase project and apply [`supabase/migrations/20261230000000_briefready_schema.sql`](./supabase/migrations/20261230000000_briefready_schema.sql) in its SQL Editor.
2. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the project's API settings.
3. In Supabase **Authentication → Providers**, enable Google and enter the OAuth client ID and secret from Google Cloud.
4. In Google Cloud, add the Supabase-provided callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI.
5. In Supabase **Authentication → URL Configuration**, set the site URL and add the app callback URL to the redirect allow list, for example `http://localhost:3000/auth/callback` and `https://<your-domain>/auth/callback`.
6. Restart the app. Saving a guest request requires explicit confirmation before the request is temporarily held in `sessionStorage` for up to 10 minutes to survive Google sign-in. The request is uploaded only after authentication; the handoff is cleared after upload, cancellation, or expiry.

`SUPABASE_SERVICE_ROLE_KEY` is required server-side for account deletion and the shared Hosted AI usage controls. It must never be exposed with a `NEXT_PUBLIC_` name or sent to the browser. Saved briefs are user-owned and protected with database row-level security. No request text is written to application logs.

## Request analysis and privacy

The **Analysis method** defaults to **Hosted AI (Google Gemini)**, which still requires explicit consent before any request text is sent. Users can switch to **Deterministic** (BriefReady's `/api/analyze` endpoint, no external model) or **Local AI (Browser WebGPU)** at any time.

- **Local AI (Browser WebGPU, optional):** Targets desktop Chrome/Edge on Windows and requires opting in to downloading `Llama-3.2-3B-Instruct-q4f16_1-MLC` (~2.3 GB VRAM). Request text stays strictly in the browser — it is never sent to a server and never passes through the Hosted-mode PII scanner. Local outputs must pass the citation-validity (>= 95%) and zero-unsupported-Confirmed gate; if WebGPU is unavailable, download/inference fails, or the gate rejects the output, BriefReady falls back to in-browser deterministic analysis.
- **Hosted AI (Google Gemini):** Requires a fresh, explicit consent before the request is sent. The consent names Google Gemini and discloses best-effort PII redaction (patterns plus named-entity recognition), with no preview and no guarantee of anonymization. If the scanner fails, no provider request is made unless the user separately consents to unredacted pass-through.

Gemini uses the stateless `generateContent` API (default model `gemini-3.5-flash-lite`; optional `GEMINI_MODEL` override). Keep `GEMINI_API_KEY` server-side. Hosted requests are limited to 20,000 characters and 2,048 output tokens. Model output must pass strict shape, exact quote/offset, and literal-evidence validation against the original request. Citations that overlap a redacted span are not remapped and cannot support Confirmed findings. If Gemini fails, rate-limits, or returns invalid output, the user receives deterministic analysis instead.

Before enabling Hosted AI, apply [`supabase/migrations/20261231000000_hosted_ai_usage.sql`](./supabase/migrations/20261231000000_hosted_ai_usage.sql) after the existing schema migration, then configure `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` as server-only environment variables. This migration adds shared atomic request limits of 10 requests per client address per UTC day and 500 per project per UTC day. It stores only daily request/token aggregates and an HMAC of the client address, never the raw address or request text; rows older than 30 days are removed when a new reservation is processed. If quota controls are unavailable or exhausted, the request is not sent to Gemini and deterministic analysis is returned.

## Checks

```bash
npm test
npm run lint
npx tsc --noEmit
npm run build
```

## Product and design notes

- See [AGENTS.md](./AGENTS.md) for phase boundaries, privacy decisions, and implementation instructions.
- See [DESIGN.md](./DESIGN.md) for the visual design reference.
- Request fixtures live in [fixtures/requests.json](./fixtures/requests.json).
- Phase progression and approval gates are recorded in [AGENTS.md](./AGENTS.md).

Live end-to-end verification of Google OAuth, Gemini, and desktop Chrome/Edge WebGPU model download remains pending.
