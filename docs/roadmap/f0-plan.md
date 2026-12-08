---
id: roadmap-f0-plan
layer: roadmap
status: draft
phase: F0
depends_on:
  [
    roadmap-phases,
    adr-001,
    adr-002,
    adr-004,
    arch-offline-sync,
    arch-redis,
    arch-multitenancy-security,
    arch-tech-stack,
  ]
summary: 'Plan de ejecución de F0: spike de PowerSync con go/no-go, luego monorepo, infra local, RLS, auth, pipeline de comandos, Redis y PWA.'
---

# Plan de la Fase 0: Fundaciones

Alcance y criterios de aceptación (AC-F0-01..06): [phases.md](./phases.md#f0). Este archivo solo define **orden, tareas y salida de cada etapa**.

## Decisiones tomadas para F0

| Tema           | Decisión                                                                   | Dueño de la definición                                                        |
| -------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Acceso a datos | Drizzle (esquema TS + drizzle-kit); políticas RLS en migraciones SQL       | [tech-stack](../architecture/tech-stack.md#decisiones-técnicas-pendientes-f0) |
| Orden          | Spike de sync primero, con go/no-go antes de construir encima              | Este archivo                                                                  |
| Despliegue     | Solo local (docker-compose + CI); hosting se decide antes del piloto de F2 | [tech-stack](../architecture/tech-stack.md#decisiones-técnicas-pendientes-f0) |
| Runtime        | Node 26 (LTS), pnpm, TypeScript estricto, ESM                              | Este archivo                                                                  |

## Etapa 0: Spike de sincronización (time-box: 2 semanas)

Código desechable en `spikes/powersync/`; no se reutiliza en `apps/`.

Tareas:

1. docker-compose mínimo: Postgres con `wal_level=logical`, PowerSync Service autohospedado, una API Hono mínima.
2. Esquema de juguete: `tenant`, `branch`, `service_order (id, tenant_id, branch_id, plate, status)`, `command_log`.
3. Sync Streams parametrizados por `tenant_id` y `branch_ids` del JWT.
4. Cliente React con SDK web de PowerSync (SQLite WASM + OPFS) y driver Drizzle.
5. Escritura por comando: tabla local `commands` + proyección optimista en una transacción; el conector de subida envía solo comandos ([offline-sync-design](../architecture/offline-sync-design.md#camino-de-escritura)).
6. Playwright con dos contextos de navegador (tablet A y B) y `context.setOffline()`.

Preguntas que el spike responde (cada una con evidencia: test o medición):

| #   | Pregunta                                                                         | Criterio de éxito                                          |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| S1  | ¿Una OS creada offline en A llega a B y a Postgres al reconectar sin duplicados? | Test E2E verde 10 veces seguidas                           |
| S2  | ¿El checkpoint respeta comandos pendientes de subir (no pisa la proyección)?     | Test: comando pendiente + cambio remoto sobre la misma OS  |
| S3  | ¿Filtrar el CRUD de la proyección y subir solo comandos rompe el checkpoint?     | Sin estados huérfanos tras 100 comandos                    |
| S4  | ¿Las reglas aíslan tenants y sucursales?                                         | Test negativo: cliente del tenant A no recibe filas de B   |
| S5  | ¿Un comando rechazado queda visible y la proyección se revierte?                 | Test con transición inválida                               |
| S6  | ¿Tamaño de la BD local y tiempo de sync inicial con datos realistas?             | Medición con 20k vehículos y 90 días de OS de una sucursal |
| S7  | ¿Funciona OPFS en los navegadores objetivo (Chrome Android, Safari iPad)?        | Prueba manual en dispositivos reales                       |

Salida: `docs/architecture/spikes/spike-powersync.md` con resultados de S1–S7 y la decisión:

- **Go**: [ADR-001](../architecture/adr/ADR-001-local-first-powersync.md) pasa a `Aceptado`.
- **No-go**: se repite el spike con ElectricSQL o Zero (time-box de 1 semana cada uno) y se reescribe ADR-001.

**Estado (2026-12-08):** S1–S6 verdes; S7 pendiente en dispositivos reales. Decisión: avanzar con las etapas siguientes y cerrar S7 en paralelo ([informe](../architecture/spikes/spike-powersync.md)).

## Etapa 1: Monorepo y herramientas

1. Layout de [tech-stack](../architecture/tech-stack.md#layout-del-monorepo-propuesto): `apps/{web,api,worker}`, `packages/{domain,db,sync}`, `infra/`.
2. TypeScript estricto con project references; ESLint + Prettier; Vitest; Playwright.
3. CI (GitHub Actions): install, lint, typecheck, test unitario, test de integración con servicios Postgres y Redis, build.
4. Scripts raíz: `dev`, `test`, `lint`, `typecheck`, `build`, `db:migrate`, `db:generate`.

Salida: CI verde con un test trivial por paquete.

## Etapa 2: Infraestructura local

`infra/docker-compose.yml` con: Postgres (replicación lógica), PowerSync Service, `redis-cache` (`allkeys-lru`, sin persistencia), `redis-queue` (`noeviction`, AOF), SeaweedFS como S3 local (las imágenes de MinIO dejaron de ser públicas).

- Init de Postgres: bases `lubriflow` y `lubriflow_test`; roles `lubriflow_migrator` (dueño), `lubriflow_app` (sin `BYPASSRLS`), rol de replicación para PowerSync.
- Configuración por `.env.example`; los valores por defecto funcionan sin `.env`.

Salida: `docker compose up -d` deja todo sano (healthchecks).

## Etapa 3: Base de datos y aislamiento

1. `packages/db`: esquema Drizzle de las tablas de F0 de [erd-core.mmd](../architecture/diagrams/erd-core.mmd): `tenant`, `branch`, `app_user`, `user_branch_role`, `collaborator`, `device`, `terminal`, `bay`, `command_log`, `outbox`, y un `service_order` mínimo (se amplía en F1).
2. Migración SQL de RLS: `ENABLE` + `FORCE` + política `tenant_isolation` por tabla; FK compuestas con `tenant_id` ([multitenancy-security](../architecture/multitenancy-security.md#aislamiento-de-datos)).
3. Helper de transacción en la API que fija `SET LOCAL app.tenant_id`.
4. Test de cobertura de RLS sobre el catálogo de Postgres (AC-F0-03).

## Etapa 4: Auth, tenancy y dispositivos

1. CLI de plataforma: crear tenant con su primer OWN ([RN-040](../business/business-rules.md#rn-040)).
2. Login email + contraseña (argon2id), access JWT corto, refresh rotado con detección de reuso, logout, revocación al desactivar.
3. Registro y revocación de dispositivos; terminales y bahías por sucursal.
4. Usuarios, roles por sucursal y reglas de escalamiento ([actors-and-permissions](../business/actors-and-permissions.md)).
5. Endpoint que emite el token de PowerSync con claims `tenant_id`, `branch_ids`, `device_id` (vía JWKS).
6. Test de escaneo de rutas: toda ruta no pública declara roles.

## Etapa 5: Pipeline de comandos

1. `packages/domain`: sobre de comando (zod), registro de tipos con versión, códigos de rechazo, UUIDv7.
2. API `sync-ingest`: lotes (`getCrudBatch`) ordenados por `deviceSeq`, rechazos con 200, idempotencia por PK de `command_log`, validación, aplicación y `outbox` en la misma transacción ([ADR-002](../architecture/adr/ADR-002-command-event-writes.md)).
3. Comandos de F0: `CreateOrder` mínimo y `ChangeOrderStatus` mínimo (para probar conflictos); se reemplazan en F1.
4. Outbox dispatcher → BullMQ.
5. Tests: reenvío idempotente (AC-F0-02), conflicto entre dos dispositivos, rechazo con código.

## Etapa 6: Redis

1. Capa de caché con namespaces `{env}:v{n}:t:{tenantId}…`, cache-aside y fallback a Postgres ([redis-strategy](../architecture/redis-strategy.md)).
2. Rate limiting de login y PIN, con contador de respaldo en Postgres.
3. Locks con token (`SET NX PX` + liberación por script).
4. `apps/worker` con BullMQ y una cola de prueba alimentada por el outbox.
5. Tests: Redis caído (AC-F0-05) y aislamiento de claves entre tenants.

## Etapa 7: PWA

1. Shell instalable (vite-plugin-pwa) que precachea todos los assets, incluidos workers y WASM; React, Tailwind, shadcn/ui; indicador online/offline y de comandos pendientes.
2. Login, selección de sucursal, sesión offline ([multitenancy-security](../architecture/multitenancy-security.md#sesión-offline)).
3. Integración de PowerSync de producción en `packages/sync` (lo aprendido en el spike, reescrito).
4. Modo dispositivo compartido: identificación por nombre + PIN offline con hashes locales y bloqueo por intentos (AC-F0-06).
5. Pantalla mínima de OS de prueba (crear, cambiar estado) y bandeja de comandos rechazados para el MGR.

## Etapa 8: Cierre de F0

1. E2E de AC-F0-01 en CI (dos contextos de Playwright, modo offline).
2. Recorrer AC-F0-01..06 y marcar cada uno con el test que lo prueba.
3. Actualizar estados: ADR-001, ADR-002 y ADR-004 a `Aceptado` si se cumplieron; frontmatter de los docs afectados.

## Estado de cierre (2026-12-08)

| Criterio     | Test                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| AC-F0-01     | `apps/web/e2e/f0-foundations.spec.ts` (comando offline en A llega a B y a Postgres una vez); la OS completa se cubre en F1 |
| AC-F0-02     | `apps/api/test/sync.test.ts` (replay idempotente)                                                                          |
| AC-F0-03     | `apps/api/test/rls.test.ts` (cobertura de RLS y aislamiento)                                                               |
| AC-F0-04     | `spikes/powersync/e2e/sync.spec.ts` S4; en la app, streams filtrados por claims firmados                                   |
| AC-F0-05     | `apps/api/test/redis.test.ts` y `sync.test.ts` (outbox con Redis caído)                                                    |
| AC-F0-06     | `apps/web/e2e/f0-foundations.spec.ts` y `apps/web/src/lib/pin.test.ts`                                                     |
| H5 del spike | `apps/web/e2e/f0-offline-start.spec.ts` (PWA abre sin red)                                                                 |

Pendiente: S7 en dispositivos reales.

## Paralelismo

```text
Etapa 0 (spike) ──go──► Etapa 1 ─► Etapa 2 ─► Etapa 3 ─┬─► Etapa 4 ─┬─► Etapa 7 ─► Etapa 8
                                                       ├─► Etapa 5 ─┤
                                                       └─► Etapa 6 ─┘
```

Las etapas 4, 5 y 6 se pueden hacer en paralelo una vez que exista el esquema base.

## Riesgos

| Riesgo                                                                | Mitigación                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| OPFS o SQLite WASM inestable en Safari iPad                           | S7 en el spike; definir dispositivos soportados antes de F1            |
| Los Sync Streams no cubren un caso de alcance por sucursal            | S4 validado; si aparece un caso nuevo, filtrar con tablas de membresía |
| El patrón "subir solo comandos" choca con el modelo CRUD de PowerSync | S2 y S3; alternativa: subir CRUD de la tabla `commands` únicamente     |
| OQ-007 (caídas de internet) sin respuesta                             | Asumir 8 h offline para dimensionar; revisar al responderse            |
