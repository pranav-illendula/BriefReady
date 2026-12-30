# BriefReady

BriefReady helps freelancers and small teams turn a project request into a reviewable brief. The workspace keeps the original request beside confirmed, unclear, and missing details, with source citations and follow-up questions.

## Current phase

Phase 3 adds deterministic request analysis, source-verified citations, missing-field questions, and strict structured-output validation. Analysis does not call OpenAI or Gemini. A server-side, best-effort PII scanner is available for later Hosted AI integration; it is not used for deterministic or Local AI processing. If scanning fails, it returns a state requiring additional user consent rather than returning the original text for pass-through. The illustrative sample remains separate from generated analysis.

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

`SUPABASE_SERVICE_ROLE_KEY` is optional for ordinary sign-in and brief management. Set it only as a server-side secret if account deletion should be enabled; never expose it with a `NEXT_PUBLIC_` name. Saved briefs are user-owned and protected with database row-level security. No request text is written to application logs.

## Request analysis and privacy

The current **Review request** action sends the request to BriefReady's own `/api/analyze` endpoint for deterministic processing only; no external AI provider receives it. The endpoint limits input size, validates the output shape, verifies each citation against the original source offsets, and will not leave an unsupported finding Confirmed. These deterministic checks are intentionally limited; verify every finding and citation. OpenAI/Gemini processing and the consent flow are a later phase.

Hosted-mode PII redaction uses patterns plus in-process named-entity recognition and is best-effort, not guaranteed anonymization. It is only for Hosted AI and has no per-request redaction preview. The scanner module is not called by the current deterministic endpoint. A scanner failure signals that additional explicit consent would be required before any unredacted hosted pass-through; the provider request itself is not implemented yet.

## Checks

```bash
npm test
npm run lint
npm run build
```

## Product and design notes

- See [AGENTS.md](./AGENTS.md) for phase boundaries, privacy decisions, and implementation instructions.
- See [DESIGN.md](./DESIGN.md) for the visual design reference.
- Request fixtures live in [fixtures/requests.json](./fixtures/requests.json).
- Phase progression and approval gates are recorded in [AGENTS.md](./AGENTS.md).

Hosted AI, local WebGPU inference, and generated request analysis are planned phases and are not available yet.
