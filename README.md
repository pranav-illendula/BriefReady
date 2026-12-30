# BriefReady

BriefReady helps freelancers and small teams turn a project request into a reviewable brief. The workspace keeps the original request beside confirmed, unclear, and missing details, with source citations and follow-up questions.

## Current phase

The initial application scaffold and responsive workspace UI are ready. The page includes an illustrative sample review; the analysis service, authentication, saving, and AI providers are not connected yet. Do not treat the sample as generated analysis.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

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

Hosted AI, local WebGPU inference, Google sign-in, and Supabase persistence are planned phases and are not available in this scaffold.
