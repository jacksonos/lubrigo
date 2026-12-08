# AGENTS.md

Vendor-neutral context for AI coding agents working on LubriFlow.
Keep it short and factual: only what an agent cannot infer from the code.

## Project

- **Name:** LubriFlow
- **What:** multi-tenant SaaS PWA (local-first, works offline) for oil-change shops and car washes in Peru.
- **Stack:** pnpm monorepo, Node >= 26, TypeScript 6 run directly by Node (type stripping).
  - `apps/api`: Hono 4 API, Drizzle ORM on PostgreSQL 17 with Row Level Security, Redis (cache + BullMQ queues).
  - `apps/worker`: BullMQ processors and scheduled jobs.
  - `apps/web`: React 19 + Vite PWA, Tailwind v4, PowerSync (SQLite on OPFS) for offline sync.
  - `packages/domain`: pure business rules shared by web and api. `packages/db`: schema, migrations, RLS. `packages/sync`: Sync Streams and local schema.
- **Docs:** `docs/INDEX.md` routes to business rules, ADRs and the roadmap (Spanish).

## Commands

Run from the repo root.

| Purpose                                                                         | Command                                                                                                         |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Install deps                                                                    | `pnpm install`                                                                                                  |
| Local infra (Postgres, PowerSync, Redis x2, S3)                                 | `pnpm infra:up` / `pnpm infra:down` / `pnpm infra:reset`                                                        |
| Migrate dev / test DB                                                           | `pnpm db:migrate` / `pnpm db:migrate:test`                                                                      |
| New migration from schema changes                                               | `pnpm db:generate`                                                                                              |
| Run API / worker / web                                                          | `pnpm dev:api` / `pnpm dev:worker` / `pnpm dev:web`                                                             |
| Create a tenant                                                                 | `pnpm --filter @lubriflow/api tenant:create --ruc … --name … --owner-email … --owner-name … --owner-password …` |
| Test (unit + API integration; needs `pnpm infra:up` and `pnpm db:migrate:test`) | `pnpm test`                                                                                                     |
| E2E (needs infra, API and web running)                                          | `pnpm e2e` (`E2E_BASE_URL=http://localhost:4173` for the built PWA)                                             |
| Lint                                                                            | `pnpm lint`                                                                                                     |
| Typecheck                                                                       | `pnpm typecheck`                                                                                                |
| Format / check formatting                                                       | `pnpm format` / `pnpm format:check`                                                                             |
| Build                                                                           | `pnpm build`                                                                                                    |

> Agents rely on these rows (`test-runner` runs them as listed). Mark unknown ones `_TBD_`; never guess.

## Conventions

- Commits: Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`), in English. No AI attribution in commits or PRs.
- Never commit secrets (`.env*`, credentials, `.keys/`).
- Small, focused changes: one task ≈ one commit.
- Code, comments and commits in English; user-facing UI text and `docs/` in Spanish.
- Erasable TypeScript syntax only; relative imports end in `.ts`.
- Writes from devices are commands (`apps/api/src/sync/registry.ts` + a module's `commands.ts`); business failures reject with a code, never a 5xx.
- Every table with `tenant_id` gets RLS from `packages/db/sql/post-migrate.sql`; synced tables are listed there and in `packages/sync/sync-config.yaml`.
- Every API route declares `isPublic()` or `requireCap(...)`; a test enforces it.
- Money is integer cents (PEN); prices include IGV.
- PowerSync local tables are views: no `ON CONFLICT` or `INSERT OR REPLACE`; use `upsertRow()` in `apps/web/src/lib/commands.ts`.
