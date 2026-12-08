# Spike: PowerSync (F0, stage 0)

Disposable code that answers questions S1–S7 of `docs/roadmap/f0-plan.md`.
Results: `docs/architecture/spikes/spike-powersync.md`. Do not reuse this code in `apps/`.

## Layout

```text
infra/    docker-compose (Postgres 17 + PowerSync 1.29.1), init SQL, sync streams
api/      Hono API: dev token, JWKS, POST /commands (idempotent, RLS)
shared/   domain rules used by both the PWA and the API
web/      React + @powersync/web client (OPFS)
e2e/      Playwright: S1-S5 (sync.spec.ts) and S6 (sizing.spec.ts)
```

## Run

Ports: Postgres 55432, PowerSync 18080, API 18787, web 5174.

```sh
pnpm install
pnpm infra:up          # Postgres + PowerSync
pnpm api               # terminal 1
pnpm web               # terminal 2
pnpm seed:perf         # optional: S6 sizing data (20k vehicles, 5.4k orders)
pnpm e2e               # all browsers; add --project=chromium to narrow
```

Open two "tablets" side by side:

- http://localhost:5174/?tenant=a&branches=a1&device=tabA
- http://localhost:5174/?tenant=a&branches=a1&device=tabB

Use DevTools → Network → Offline on one of them.

Volumes created before `02-vehicle.sql` existed need `pnpm db:vehicle` once.
`pnpm infra:reset` wipes all data.
