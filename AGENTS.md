# BriefReady Agent Instructions

## Before Starting Work

1. Read this file from top to bottom.
2. Read the section for the active phase and the completion notes for every earlier phase.
3. Work only on the active phase; do not begin later phases without the user's explicit approval.
4. Read `DESIGN.md` before implementing or changing UI. Treat it as the visual source of truth, adapting its design tokens to BriefReady's product workspace rather than copying Linear's marketing-page layout.

## Mandatory Phase Gate

After finishing a phase:

1. Run the phase's verification checks and confirm its exit criteria.
2. Update the phase status and append a concise completion note below, including files changed, behavior delivered, checks run, deviations, and unresolved risks.
3. Report the verified result and unresolved risks to the user.
4. Stop and wait for the user's explicit approval before starting another phase. Never continue across a phase boundary automatically.

If a requirement blocks safe progress within a phase, ask the user instead of silently deciding.

## Product Scope and Confirmed Decisions

BriefReady turns a project request into a reviewable, editable brief with source-backed findings, Confirmed/Unclear/Missing classifications, missing fields, prioritized questions, and copy/export. It is not a contract generator, CRM, approval system, or messaging service.

- Desktop review uses a source/results split; mobile stacks the workflow.
- Anonymous users can analyze. Google sign-in is required only when they choose to save.
- Unsaved brief contents are ephemeral. Tell users they cannot recover them after closing the website or restarting the system.
- Only after the user confirms Save to start Google sign-in, the brief may be held in `sessionStorage` for at most 10 minutes to survive the OAuth redirect. Clear it immediately after upload, cancellation, or expiry; do not use durable browser storage for unsaved briefs.
- Saving prompts for Google sign-in and uploads the brief to Supabase; explain this upload even when analysis used Local AI.
- Hosted AI requires explicit consent before request text is sent to OpenAI or Gemini. If that consent is declined, use deterministic-only analysis.
- PII detection/redaction runs only for Hosted AI, never Local AI. Hosted mode uses best-effort automated detection (patterns plus named-entity recognition), with no per-request redaction preview. Do not claim guaranteed anonymization.
- If the hosted-mode PII scanner fails or is unavailable, ask for additional explicit consent before passing unredacted text to the hosted provider. If declined, do not proceed with hosted inference; offer Local AI or deterministic analysis.
- Keep provider keys server-side. Exclude request text from logs and analytics.
- Local AI is optional, runs in-browser with WebGPU after a user opts in to downloading model weights, and targets desktop Chrome/Edge on Windows.
- A 3B 4-bit model is the initial practical baseline, not a guaranteed final model choice. It must achieve at least 95% citation validity and tri-state coverage on representative fixtures, with zero unsupported Confirmed items; otherwise reject its output or fall back.

## Design Direction

Use the attached `DESIGN.md` as the visual foundation:

- Near-black canvas `#010102`; layered charcoal surfaces such as `#0f1011` and `#141516`; fine borders such as `#23252a`.
- Light primary text `#f7f8f8` with muted secondary text.
- Use Linear lavender `#5e6ad2` sparingly for primary actions, focus, and links; do not add decorative gradients or competing bright accents.
- Use a system sans stack or a suitable available substitute; the custom Linear typeface is not assumed to be available.
- Prefer restrained borders and surface hierarchy over heavy shadows; use compact controls and moderate corner radii.
- Apply the visual language to BriefReady's source/review workspace, not to a Linear marketing-page clone.
- Preserve accessible contrast, visible keyboard focus, and usable touch targets even if that requires adapting a token.

## Technology and Environment Contract

Planned stack: Next.js, TypeScript, Supabase PostgreSQL/Auth, Vercel, OpenAI and Gemini server-side integrations, browser WebGPU local inference, deterministic analysis fallback.

Expected environment variable names (never commit actual secrets):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; needed for account deletion and Hosted AI quota controls)
- `OPENAI_API_KEY`
- `GEMINI_API_KEY`
- `OPENAI_MODEL` (optional server-only model override)
- `GEMINI_MODEL` (optional server-only model override)

Google OAuth provider credentials and redirect URLs are configured in Supabase and the deployment dashboard. Local WebGPU inference must not require hosted AI keys.

Use the package scripts established during the application scaffold. At minimum, document and run the relevant lint, test, and production-build commands as they become available. Do not claim a check passed unless it was run.

## Intended Project Outline

```text
app/                       Next.js routes and API handlers
components/workspace/      Source, findings, questions, and export UI
lib/analysis/              Shared contracts and deterministic analysis
lib/providers/             OpenAI, Gemini, and browser-local adapters
lib/pii/                   Hosted-mode PII detection and redaction
lib/validation/            Schema and source-citation verification
lib/supabase/              Auth, persistence, and database access
fixtures/                  Representative analysis requests and expected traits
tests/                     Unit, component, integration, and end-to-end tests
```

Adjust this outline only when implementation evidence justifies a change; record deviations in the phase log.

## Phase Index

| Phase | Name | Status | Prerequisite |
|---|---|---|---|
| 0 | Project baseline and requirements | Complete | None |
| 1 | Application scaffold and design system | Complete | Phase 0 approval received |
| 2 | Supabase authentication and persistence | Complete; application-level OAuth testing pending | Phase 1 approval received |
| 3 | Request analysis and structured extraction | Complete | Phase 0 approval |
| 4 | OpenAI and Gemini providers | Implementation complete; live configuration verification pending | Phase 3 |
| 5 | Editable brief, questions, and export | Complete | Phases 1 and 3 |
| 6 | Optional browser WebGPU local AI | Complete; hardware WebGPU download benchmark pending | Phase 3 |
| 7 | Quality, security, accessibility, and privacy | Complete | Phases 2, 4, 5, and 6 |
| 8 | Deployment and handover | Pending | Phase 7 |

## Phase 0 - Project Baseline and Requirements

**Scope:** Record confirmed product/privacy decisions, establish the repository agent workflow, define the intended architecture/environment, and add representative request fixtures.

**Exit checks:**

- This `AGENTS.md` contains the project outline, design guidance, phase protocol, environment contract, and phase log.
- `fixtures/requests.json` covers complete, incomplete, ambiguous, and prompt-injection-containing requests.
- Fixture JSON parses successfully.

**Status:** Complete; explicit user approval for Phase 1 received.

## Phase 1 - Application Scaffold and Design System

**Scope:** Create the Next.js/TypeScript application shell and the responsive source/review workspace using `DESIGN.md`.

**Exit checks:**

- Desktop shows source and review panels side by side; mobile stacks them.
- The source input, sample review, citations, missing fields, questionnaire, guest/signed-in identity states, save notice, empty state, loading state, and unavailable-analysis/validation notices are represented.
- The sample is explicitly labeled illustrative and never presented as generated analysis.
- Keyboard focus and responsive layouts are checked; lint, tests, and production build pass.

**Status:** Complete; explicit user approval for Phase 2 received.

## Phase 2 - Supabase Authentication and Persistence

**Scope:** Add Google OAuth, user-owned Supabase PostgreSQL persistence, and save/load/delete flows, including account deletion.

**Entry:** Phase 1 completion reported; user approval required.

**Exit checks:** RLS isolates users' records; anonymous workspace use remains available; an explicit Save action explains the upload, prompts Google sign-in for guests, and stores the chosen brief. Authenticated users can list, load, delete briefs, sign out, and request account deletion. The OAuth pending-save handoff is limited to 10 minutes in `sessionStorage`.

**Status:** Implementation complete; user reports Supabase and Google dashboard configuration is complete. Application-level OAuth, session, RLS, and persistence verification remains pending.

## Phase 3 - Request Analysis and Structured Extraction

**Scope:** Define and implement structured extraction, source citation verification, hosted-mode PII handling, and deterministic analysis.

**Entry:** Phase 1 completion reported; user approval required.

**Exit checks:** Strict schema and source-offset checks prevent unsupported Confirmed items; deterministic fixtures complete without an AI provider. Hosted-mode PII scanning uses patterns plus named-entity recognition, makes no anonymization guarantee, and requires additional consent rather than returning unredacted text after scanner failure.

**Status:** Complete; Phase 4 is approved and in progress.

## Phase 4 - OpenAI and Gemini Providers

**Scope:** Add user-consented Hosted AI through server-side OpenAI/Gemini integrations with provider failure handling, shared request/token usage accounting, atomic quotas, and abuse controls.

**Entry:** Phase 3 complete; user approval required.

**Exit checks:** Secrets stay server-side; text is not sent without consent; PII scanner failure requires additional consent before unredacted pass-through; selected-provider output is validated against original source offsets; provider failures fall back deterministically without cross-provider failover; shared quotas and aggregate usage recording exclude request text.

**Status:** Implementation complete; live provider and Supabase quota verification pending.

## Phase 5 - Editable Brief, Questions, and Export

**Scope:** Add human editing, prioritized questions, and copy/plain-text export.

**Entry:** Phases 1 and 3 complete; user approval required.

**Exit checks:** Users can edit or remove findings and export a brief that preserves source citations and unresolved fields.

**Status:** Complete; awaiting explicit user approval before Phase 6.

## Phase 6 - Optional Browser WebGPU Local AI

**Scope:** Add opt-in in-browser model download and local inference, separate from Hosted AI and persistence.

**Entry:** Phase 3 complete; user approval required.

**Exit checks:** Model download is consented and visible; Local AI sends no request text to a server and passes its fixture quality gate or falls back safely.

**Status:** Complete; awaiting explicit user approval before Phase 7. Live multi-GB WebGPU model download and fixture benchmarking on desktop Chrome/Edge remain pending.

## Phase 7 - Quality, Security, Accessibility, and Privacy

**Scope:** Validate core flows, privacy boundaries, security controls, resilience, and accessibility.

**Entry:** Phases 2, 4, 5, and 6 complete; user approval required.

**Exit checks:** Targeted tests pass; privacy, security, and accessibility checks are recorded with unresolved risks.

**Status:** Complete; awaiting explicit user approval before Phase 8.

## Phase 8 - Deployment and Handover

**Scope:** Deploy and verify the judge-accessible Vercel demo and provide setup/handover guidance.

**Entry:** Phase 7 complete; user approval required.

**Exit checks:** Public demo, auth, persistence, AI fallback, and export are verified for evaluation.

**Status:** Pending.

## Later Phase Notes

For each phase, add a completion summary here only after its exit checks pass. Keep each note concise and include verification results and unresolved risks. The completed summaries are required reading for all later phases.

## Phase Completion Log

### Phase 0 - Project Baseline and Requirements

- **Files:** `AGENTS.md`, `fixtures/requests.json`.
- **Delivered:** Agent/phase approval protocol, project and privacy decisions, design guidance based on `DESIGN.md`, architecture outline, environment variable contract, and four representative request fixtures.
- **Verification:** Parsed `fixtures/requests.json` with PowerShell `ConvertFrom-Json`; all four fixtures loaded.
- **Deviations:** No application scaffold or package scripts created; those belong to Phase 1.
- **Unresolved risks:** Local model and hosted PII scanner choices still require implementation-time validation.
- **Next:** User approved Phase 1; that phase is now complete and awaits approval before Phase 2.

### Phase 1 - Application Scaffold and Design System

- **Files:** Next.js app shell, workspace component/styles, icon, README, test setup/configuration, and workspace tests.
- **Delivered:** Responsive source/review workspace styled from `DESIGN.md`; fixture-backed illustrative result, empty and guest/signed-in identity states, save warning, input validation, loading/unavailable-analysis notices, citation details, missing fields, and prioritized question examples. No analysis, auth, persistence, or AI provider is represented as working.
- **Verification:** `npm test` (5 passed), `npm run lint`, and `npm run build` passed. Browser checked at desktop and mobile widths; workspace panels were side-by-side on desktop and stacked on mobile; keyboard focus moved through controls.
- **Deviations:** Analysis action is an explicit non-functional scaffold notice until the extraction phase. Sample review is clearly labeled illustrative.
- **Unresolved risks:** Actual analysis, authentication, persistence, and AI provider behavior remain unimplemented.
- **Next:** User approved Phase 2; work is now limited to Supabase authentication and persistence.

### Phase 2 - Supabase Authentication and Persistence

- **Files:** Supabase SSR/browser/admin helpers, auth context and request guards, database types and migration, brief/account API routes, OAuth callback and Next.js proxy, save/saved-brief UI, pending-save validation, `.env.example`, README, and focused tests.
- **Delivered:** Google OAuth callback exchange; verified session claims for protected API operations; RLS-backed, user-owned brief create/list/read/delete; explicit save confirmation; guest OAuth save handoff limited to 10 minutes in `sessionStorage`; idempotent handoff saves; sign-out; and account deletion with cascading database relationships. Mutations enforce same-origin requests, private API responses are non-cacheable, and application logs exclude request text.
- **Verification:** `npm test` (8 passed), `npm run lint`, `npx tsc --noEmit`, and `npm run build` passed. Local browser verification confirmed the save dialog clearly discloses the pending upload and unavailable Supabase state; mobile layout was checked without horizontal overflow.
- **Deviations:** Account deletion requires the optional server-only `SUPABASE_SERVICE_ROLE_KEY`; configuration steps are documented in the README.
- **Unresolved risks:** User reports the migration was applied and Google OAuth configured, but the app-level sign-in/callback/session flow, RLS isolation, database operations, and account deletion have not been tested.
- **Configuration handoff:** User reports the `BriefReady` Supabase project and Google provider are configured, the migration and expected tables are present, and the project URL/publishable key are in `.env.local`. Google sign-in has not been tested. `.env.local` is ignored by Git; its contents were not inspected.
- **Next:** Stop at the phase gate. Do not begin Phase 3 until the user explicitly approves it.

### Phase 3 - Request Analysis and Structured Extraction

- **Files:** `lib/analysis/` contracts, deterministic extraction and validation; `lib/pii/hosted-redaction.ts`; `/api/analyze` and focused API/unit tests; workspace analysis rendering and tests; README and this phase log.
- **Delivered:** Anonymous deterministic analysis for deliverables, explicit pages/features, dates, content ownership, vague requirements, missing fields, and prioritized questions. Strict request/output validation and bounded request bodies; exact source-offset checks and literal-claim checks downgrade invalid or unsupported Confirmed findings to Unclear. Prompt-injection clauses are not treated as scope. Hosted-only PII helper combines patterns with in-process named-entity recognition, discloses best-effort redaction, and returns an additional-consent-required state without original text if scanning fails.
- **Verification:** `npm test` (18 passed), `npm run lint`, `npx tsc --noEmit`, `npm run build`, and browser verification of a complete fixture with citations and no horizontal overflow at 390px.
- **Deviations:** Deterministic extraction is deliberately heuristic and conservative; Hosted AI integration/consent wiring belongs to Phase 4, and the scanner is not called by deterministic or Local AI paths.
- **Unresolved risks:** Heuristics may miss or misclassify nuance and must be reviewed by users. PII detection is best-effort, not guaranteed anonymization; no hosted provider consumes its result yet. Live Supabase setup from Phase 2 remains unverified.
- **Next:** User approved Phase 4; work is limited to hosted AI providers.

### Phase 4 - OpenAI and Gemini Providers (implementation handoff)

- **Files:** Hosted OpenAI Responses and Gemini Interactions adapters, `/api/hosted-analyze`, source-citation remapping, consent UI, shared usage migration/types/helpers, focused provider/API/workspace/quota tests, README, and environment example.
- **Delivered:** Deterministic analysis remains the default. Hosted requests require named-provider consent, use best-effort Hosted-only PII redaction, and require a second explicit consent before unredacted pass-through if scanning fails. Provider output is mapped and validated against original source offsets; provider failure or invalid output falls back deterministically without switching providers. Server-only keys, bounded input/output, one same-provider retry, and atomic 10-per-client / 500-project daily quotas are implemented. Usage stores token/request aggregates and keyed address hashes, not request text or raw addresses.
- **Verification:** `npm test` (34 passed), `npm run lint`, `npx tsc --noEmit`, `npm run build`, and browser verification of provider-consent UI at mobile width with no horizontal overflow.
- **Deviations:** Added `SUPABASE_SERVICE_ROLE_KEY` as a server-only prerequisite for Hosted AI quota control, in addition to account deletion, and a new database migration; this prevents browsers from directly consuming or changing the quota RPC.
- **Unresolved risks:** The new migration has not been applied to the live Supabase project, the service-role key and hosted provider keys have not been configured/verified for this phase, and no live provider or quota RPC calls were attempted. `.env.local` was not inspected.
- **Next:** Stop at the phase gate. Do not begin Phase 5 until the user explicitly approves it.

### Phase 5 - Editable Brief, Questions, and Export

- **Files:** `lib/briefs/export.ts`, `lib/briefs/export.test.ts`, `components/workspace/EditableBriefReview.tsx`, `components/workspace/BriefWorkspace.tsx`, `components/workspace/BriefWorkspace.module.css`, `components/workspace/BriefWorkspace.test.tsx`, and this phase log.
- **Delivered:** Replaced the read-only analysis view with an editable review panel while keeping the illustrative sample strictly read-only. Users can edit a brief title, add/edit/remove findings (with `Edited`/`Added` markers and live status counts), preserve source citations when editing Confirmed/Unclear findings, keep Missing/unresolved fields synced across the review and export, add/edit/remove/reprioritize client questions (`P1`–`P3`, auto-sorted), reset edits back to the original analysis, copy the formatted plain-text brief to clipboard (with fallback error if clipboard access fails), and export a safely named `.txt` file. Also updated the source panel engine label to match the selected method, fixed `.providerSelect` vertical padding/sizing, and kept review/edit state strictly ephemeral (no durable storage).
- **Verification:** `npm test` (10 files, 40 passed), `npm run lint` (0 errors), `npx tsc --noEmit` (0 errors), `npm run build` (succeeded). Live browser verification at desktop (`1280×800`) and mobile (`390×844`) confirmed editing/adding/removing findings, live missing-field sync, question reprioritization/addition, clipboard copy, `.txt` download (`briefready-acme-launch-site.txt`), edit reset, updated Hosted AI engine label, zero console errors, zero failed requests, and no horizontal overflow on mobile.
- **Deviations:** Extracted `EditableBriefReview.tsx` from `BriefWorkspace.tsx` and added pure formatting helpers under `lib/briefs/export.ts`. Included minor in-scope UI fixes for `.providerSelect` spacing and accurate provider/review hints.
- **Unresolved risks:** Edits are ephemeral and are not yet persisted to the normalized Supabase `brief_findings`/`brief_citations`/`brief_questions` tables (saving still stores `source_text` only). Phase 2 live Google OAuth and Phase 4 live provider/quota verification remain pending because `.env.local` is empty (0 bytes).
- **Next:** Stop at the phase gate. Do not begin Phase 6 until the user explicitly approves it.

### Phase 6 - Optional Browser WebGPU Local AI (plus Light Mode, Standalone Sign-In, Gemini-Only)

- **Files:** `package.json`, `package-lock.json`, `lib/providers/local-webgpu.ts`, `lib/providers/local-webgpu.test.ts`, `lib/providers/hosted.ts`, `lib/providers/hosted.test.ts`, `app/api/hosted-analyze/route.ts`, `app/api/hosted-analyze/route.test.ts`, `app/globals.css`, `app/layout.tsx`, `components/workspace/BriefWorkspace.tsx`, `components/workspace/BriefWorkspace.module.css`, `components/workspace/BriefWorkspace.test.tsx`, `.env.example`, `README.md`, and this phase log.
- **Delivered:**
  - **Light-mode FOUC fix (post-Phase 6 verification):** Added a tiny static pre-hydration `<script>` in `app/layout.tsx` reading `briefready:theme` so hard reloads in light mode paint with `data-theme="light"` immediately (confirmed in SSR HTML and browser reload).
  - **Gemini live model fix:** Live API testing against `.env.local` revealed `models/gemini-2.5-flash-lite` returned `404` ("no longer available to new users"), with Google directing callers to `models/gemini-3.5-flash-lite`. Updated the default model in `lib/providers/hosted.ts`, `hosted.test.ts`, `.env.example`, and `README.md` to `gemini-3.5-flash-lite` (`generateContent` API).
  - **Optional Browser WebGPU Local AI:** Added lazy-loaded `@mlc-ai/web-llm` adapter (`Llama-3.2-3B-Instruct-q4f16_1-MLC`, ~2,264 MB VRAM baseline), opt-in download consent UI with progress bar and unload button, WebGPU detection, and strict runtime/fixture quality gates (`>= 95%` citation validity, tri-state coverage helper, zero unsupported Confirmed items). Local AI never calls a server or Hosted-mode PII scanner and falls back to in-browser deterministic analysis if WebGPU is unavailable, download/inference fails, or output is rejected.
  - **Gemini-only Hosted AI:** Fixed Gemini adapter to use stateless `generateContent` (`gemini-2.5-flash-lite`) with `responseJsonSchema`, `usageMetadata` token parsing, and no retry on `429` free-tier rate limits. Removed OpenAI code paths, env vars, and UI options.
  - **Standalone guest Sign in:** Added a compact topbar `Sign in` button for guests that starts Google OAuth without requiring a brief in the editor or touching `sessionStorage`. Updated signed-in Save dialog copy to disclose Supabase upload even when analysis used Local AI.
  - **Light / Dark theme toggle:** Added full light-mode tokens in `globals.css`, migrated hardcoded dark colors in `BriefWorkspace.module.css` to CSS variables, and added an accessible sun/moon topbar toggle persisted strictly as `briefready:theme` in `localStorage` (no brief data stored).
- **Verification:** `npm test` (11 files, 48 passed), `npm run lint` (0 errors), `npx tsc --noEmit` (0 errors), `npm run build` (succeeded with `.env.local` loaded). Live verification confirmed: `GET /` includes pre-hydration theme script and light mode persists across reload with no flash; `GET /api/briefs` returns `401` (Supabase configured); Save dialog enables **Continue with Google**; Supabase `/auth/v1/authorize?provider=google` returns `302` to `https://accounts.google.com/o/oauth2/v2/auth` with no error; live `POST /api/hosted-analyze` (`gemini-3.5-flash-lite`) returned `200 mode="hosted" disclosure="redacted" redactionDisclosure="best-effort"` with `0` bad offsets, `0` PII leaks in findings, 3 non-literal claims safely downgraded to `Unclear`, and `public.hosted_ai_usage` updated atomically (`request_count: 3`, `input_tokens: 196`, `output_tokens: 416`, 64-char HMAC hash, no request text).
- **Deviations:** Included user-requested Light Mode toggle, standalone `Sign in`, OpenAI removal, pre-hydration theme script, and `gemini-3.5-flash-lite` default model update. Added `briefready:theme` UI preference key in `localStorage` (unsaved brief content remains strictly ephemeral).
- **Unresolved risks:** Interactive Google login completion (browser sandbox blocks external auth origin) and hardware desktop Chrome/Edge WebGPU download + 95% fixture benchmarking of `Llama-3.2-3B-Instruct-q4f16_1-MLC` (~2.3 GB VRAM) still require manual verification in your desktop browser. Note live Gemini `3.5-flash-lite` paraphrasing triggered 3 conservative literal-evidence downgrades to `Unclear`, which can be tuned via prompt/validation review in Phase 7 if desired.
- **Next:** Stop at the phase gate. Do not begin Phase 7 until the user explicitly approves it.

### Phase 7 - Quality, Security, Accessibility, and Privacy

- **Files:** `next.config.ts`, `app/api/hosted-analyze/route.ts`, `app/api/hosted-analyze/route.test.ts`, `app/api/briefs/route.ts`, `app/api/briefs/route.test.ts`, `app/auth/callback/route.test.ts`, `lib/supabase/request-security.test.ts`, `lib/providers/analysis-schema.ts`, `components/workspace/BriefWorkspace.tsx`, `components/workspace/BriefWorkspace.module.css`, `components/workspace/BriefWorkspace.test.tsx`, and this phase log.
- **Delivered:**
  - **Security:** Added baseline HTTP security headers in `next.config.ts` (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`). Enforced `isSameOriginRequest(request)` on `POST /api/hosted-analyze` (prevents cross-site Hosted AI quota drain). Replaced unbounded `request.json()` with `readJsonBody()` byte-bounding on `POST /api/briefs`.
  - **Privacy & resilience:** Cleared `PENDING_SAVE_KEY` immediately on `4xx` responses during `resumePendingSave()`. Updated guest Save dialog copy to accurately describe pre-OAuth approval and automatic post-redirect upload. Combined provider notices with validation warnings instead of overwriting. Tightened `ANALYSIS_SYSTEM_INSTRUCTIONS` so Gemini outputs exact verbatim phrases for `Confirmed` items without weakening strict validation.
  - **Accessibility:** Added keyboard-accessible `Skip to workspace` link (`#main-content`), added `aria-labelledby="review-title"` on Panel 02, and verified focus trapping, `Escape` close/focus return, tab order, contrast, and mobile stacking.
  - **Targeted tests:** Added `app/api/briefs/route.test.ts`, `app/auth/callback/route.test.ts`, and `lib/supabase/request-security.test.ts`, and expanded `hosted-analyze/route.test.ts` and `BriefWorkspace.test.tsx`.
- **Verification:** `npm test` (14 files, 58 passed), `npm run lint` (0 errors), `npx tsc --noEmit` (0 errors), `npm run build` (succeeded). Privacy/secret audit confirmed server-only secrets, zero OpenAI code references, zero `localStorage` brief content (theme string only), zero request text/raw IPs in logs. Live probe confirmed all 4 security headers, `403` cross-origin & missing-Origin on `/api/hosted-analyze`, `401`/`404`/`403` on `/api/briefs`, and live `gemini-3.5-flash-lite` improved from `warnings=3` (`1 confirmed, 3 unclear`) to **`warnings=0` (`3 confirmed, 2 missing`, `0` bad offsets, `0` PII leaks)**. Browser verified at desktop (`1280×800`) and mobile (`390×844`): skip link focus, landmarks, topbar Tab order, Save dialog focus trap/Escape/wording, review edit controls, light/dark contrast, zero horizontal overflow, 0 console errors, 0 failed requests.
- **Deviations:** Did not add a strict `Content-Security-Policy` header initially; followed up immediately during Security QA (Steps 1–3) below.
- **Unresolved risks:** Interactive Google OAuth completion (blocked by browser sandbox external auth origin) and hardware desktop Chrome/Edge WebGPU download + 95% fixture benchmarking of `Llama-3.2-3B-Instruct-q4f16_1-MLC` (~2.3 GB VRAM) still require manual verification in your desktop browser. Note `127.0.0.1` vs `localhost` local hostname quirk remains by design (avoiding untrusted `Host` header comparisons); test locally on `http://localhost:3000`.
- **Next:** Stop at the phase gate. Do not begin Phase 8 until the user explicitly approves it.

### Security QA Follow-Up (Steps 1–3 — CSP, Conditional HSTS, OAuth Regression Tests)

- **Files:** `lib/security/headers.ts`, `lib/security/headers.test.ts`, `next.config.ts`, `proxy.ts`, `app/auth/callback/route.ts`, `app/auth/callback/route.test.ts`, and this log entry.
- **Delivered:**
  - **Enforced CSP:** Implemented a shared CSP builder reused by `next.config.ts` (covers static assets) and `proxy.ts` (adds `upgrade-insecure-requests` only on non-loopback production HTTPS). Includes `default-src 'self'`, `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'` (`'unsafe-eval'` only in development), `style-src 'self' 'unsafe-inline'`, `img-src 'self' blob: data:`, `font-src 'self'`, `connect-src 'self' <exact NEXT_PUBLIC_SUPABASE_URL origin> https://huggingface.co https://*.huggingface.co https://*.hf.co https://raw.githubusercontent.com`, `worker-src 'self' blob:`, `child-src 'self' blob:`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. Server-only `generativelanguage.googleapis.com` and top-level `accounts.google.com` redirects are intentionally omitted from `connect-src`.
  - **Conditional HSTS:** `proxy.ts` sets `Strict-Transport-Security: max-age=31536000` (no `includeSubDomains` or `preload`) strictly when `NODE_ENV === "production"`, protocol/forwarded-proto is `https`, and hostname is not loopback (`localhost`, `127.0.0.1`, `::1`). Parses `Host` via `new URL()` so bracketed IPv6 loopback (`[::1]`) is handled accurately.
  - **OAuth Redirect Hardening & Tests:** Confirmed `safeReturnPath()` guards every redirect branch; added ASCII control-character rejection (`[\u0000-\u001f\u007f]`), `try/catch` around `new URL()`, and normalized return output (`pathname + search + hash`). Added regression tests for `https://evil.example`, `//evil.example`, `/\evil.example`, `/\t/evil.example`, `/safe-path`, and `/safe-path?tab=briefs`.
- **CSP Trade-Offs:**
  - `'unsafe-inline'` remains in `script-src` because `cacheComponents: true` + `partialPrefetching: true` statically prerenders `/` (`○ /`), and Next.js 16 explicitly documents that nonce-based CSP is incompatible with Partial Prerendering/static shells (and our static pre-hydration `themeInitScript` runs before React). Upgrading to a strict nonce-based CSP would require opting `/` out of static prerendering/PPR (`connection()`) or adopting experimental Next.js SRI once stabilized.
  - `'unsafe-inline'` in `style-src` supports React/Next.js inline styles and the Local AI download progress bar width.
  - `'wasm-unsafe-eval'` (not unrestricted `'unsafe-eval'`) is required solely for `@mlc-ai/web-llm` WebAssembly compilation; `*.huggingface.co` and `*.hf.co` are required for HuggingFace LFS/XetHub weight download redirects (`cdn-lfs.huggingface.co`, `cas-bridge.xethub.hf.co`).
- **Verification:** `npm test` (15 files, 63 passed), `npm run lint` (0 errors), `npx tsc --noEmit` (0 errors), `npm run build` (succeeded). Live HTTP probe confirmed localhost HTTP serves CSP without HSTS/`upgrade-insecure-requests` (even with spoofed `X-Forwarded-Proto: https`), simulated non-loopback production HTTPS serves `Strict-Transport-Security: max-age=31536000` + `upgrade-insecure-requests`, all 5 OAuth redirect cases match expected locations, all 6 API guards return `401`/`404`/`403` with `private, no-store`, and zero Gemini calls were made. Live browser verification on `http://localhost:3000` recorded `0` console errors, `0` CSP violations, and `0` failed network requests (37/37 HTTP 200) across initial load, light/dark reload persistence, sample, deterministic analysis, inline edit, copy brief, and Local AI UI card.
- **Unresolved / Manual Production Checks:** Confirm actual `Strict-Transport-Security` and `upgrade-insecure-requests` headers on the deployed HTTPS Vercel domain, verify live interactive Google OAuth sign-in/callback under the enforced CSP, and verify an actual WebLLM model download from HuggingFace/XetHub/GitHub under the enforced CSP on desktop Chrome/Edge.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
