# LubriFlow

Multi-tenant SaaS PWA (local-first) for oil-change shops and car washes in Peru.

## Documentation first

- Before designing or implementing any module, read `docs/INDEX.md` and load only the files its "Rutas por tarea" table lists for your task.
- The modular docs under `docs/` are the source of truth. `docs/vision.md` is historical only.
- Values marked `[Supuesto: OQ-xxx]` are team assumptions, not validated with real businesses: implement them, keep them configurable where cheap, and revisit when `docs/roadmap/open-questions.md` marks the question as validated.
- When a decision changes, update the single file that owns it (RN, ADR or OQ) and link to it from elsewhere; never duplicate definitions.

## Commands

| Purpose                                         | Command                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Install                                         | `pnpm install`                                                                                                  |
| Local infra (Postgres, PowerSync, Redis x2, S3) | `pnpm infra:up` / `pnpm infra:down` / `pnpm infra:reset`                                                        |
| Migrate dev / test DB                           | `pnpm db:migrate` / `pnpm db:migrate:test`                                                                      |
| New migration from schema changes               | `pnpm db:generate`                                                                                              |
| Run API / worker / web                          | `pnpm dev:api` / `pnpm dev:worker` / `pnpm dev:web`                                                             |
| Create a tenant                                 | `pnpm --filter @lubriflow/api tenant:create --ruc … --name … --owner-email … --owner-name … --owner-password …` |
| Tests (unit + API integration, needs infra)     | `pnpm test`                                                                                                     |
| E2E (needs infra, API and web running)          | `pnpm e2e` (`E2E_BASE_URL=http://localhost:4173` for the built PWA)                                             |
| Lint / typecheck / format                       | `pnpm lint` / `pnpm typecheck` / `pnpm format`                                                                  |

## Code conventions

- TypeScript run directly by Node 26 (type stripping): erasable syntax only, relative imports end in `.ts`.
- Writes from devices are commands (`apps/api/src/sync/registry.ts` + a module's `commands.ts`); business failures reject with a code, never a 5xx.
- Every table with `tenant_id` gets RLS from `packages/db/sql/post-migrate.sql`; synced tables are listed there and in `packages/sync/sync-config.yaml`.
- Every API route declares `isPublic()` or `requireCap(...)`; a test enforces it.
- Money is integer cents (PEN); IGV-inclusive prices.
