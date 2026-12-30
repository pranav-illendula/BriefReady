# BriefReady

BriefReady helps freelancers and small teams turn a project request into a reviewable brief. The workspace keeps the original request beside confirmed, unclear, and missing details, with source citations and follow-up questions.

## Current phase

Phase 2 adds Google sign-in, private Supabase brief storage, saved-brief management, and account deletion. The review sample remains illustrative; request analysis and AI providers are not connected yet. Do not treat the sample as generated analysis.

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
