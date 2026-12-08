---
id: arch-tech-stack
layer: architecture
status: draft
phase: cross-cutting
depends_on: [adr-001, adr-002, adr-004]
summary: 'Stack por capa: responsabilidades, límites (qué no debe hacer cada pieza), layout del monorepo y decisiones técnicas pendientes.'
---

# Stack técnico

Decisiones: [ADR-001](./adr/ADR-001-local-first-powersync.md), [ADR-002](./adr/ADR-002-command-event-writes.md), [ADR-003](./adr/ADR-003-sunat-series-per-terminal.md), [ADR-004](./adr/ADR-004-redis-ephemeral-and-queues.md).

## Capas

| Capa               | Tecnología                                                | Responsabilidad                                                                                               | Límite (no debe)                                                                            |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Lenguaje           | TypeScript, monorepo pnpm                                 | Un lenguaje y tipos compartidos                                                                               | —                                                                                           |
| UI                 | React + Vite + vite-plugin-pwa, Tailwind, shadcn/ui       | Pantallas, service worker, instalación                                                                        | Hablar directo con Postgres; decidir reglas de negocio por su cuenta                        |
| BD local           | SQLite WASM sobre OPFS (vía SDK web de PowerSync)         | Lecturas offline y reactivas; cola de subida                                                                  | Ser fuente de verdad                                                                        |
| Sync               | PowerSync Service                                         | Replicar Postgres → dispositivos por buckets de tenant y sucursal; tiempo real interno                        | Validar escrituras (eso lo hace la API)                                                     |
| Dominio compartido | Paquete TS puro (`packages/domain`)                       | Esquemas de comandos (zod), máquinas de estado, cálculo de precios e IGV                                      | Hacer I/O; depender de React, Hono o la BD                                                  |
| API                | Node + Hono                                               | Recibir y aplicar comandos, endpoints online (reportes, anulaciones, seguimiento público, SSE), emitir tokens | Mantener estado en memoria entre requests                                                   |
| Workers            | Node + BullMQ                                             | Envío a OSE/PSE, resumen diario, monitor de plazos, notificaciones, agregados                                 | Atender tráfico HTTP                                                                        |
| BD central         | PostgreSQL con RLS                                        | Fuente de verdad, `command_log`, outbox                                                                       | Exponer roles con `BYPASSRLS` a la API                                                      |
| Caché              | Redis (instancia `cache`)                                 | Caché, rate limiting, locks, pub/sub                                                                          | Guardar datos que no se puedan reconstruir desde Postgres                                   |
| Colas              | Redis (instancia `queue`) + BullMQ                        | Jobs persistentes con AOF                                                                                     | Ser la única copia de un job de facturación (el outbox en Postgres lo respalda)             |
| Archivos           | Almacenamiento S3-compatible                              | Fotos de check-in, logos, PDF y XML de comprobantes                                                           | Servir archivos privados sin URL firmada                                                    |
| Mensajería         | WhatsApp click-to-chat; WhatsApp Cloud API en F7          | Avisos al cliente                                                                                             | Enviar datos personales sin consentimiento ([RN-043](../business/business-rules.md#rn-043)) |
| Integraciones      | OSE/PSE por API, API de consulta DNI/RUC                  | Facturación y validación de documentos                                                                        | Llamarse desde el cliente (siempre desde la API o los workers)                              |
| Pruebas            | Vitest (unidad e integración), Playwright (E2E y offline) | Verificar RN, ADR y criterios de fase                                                                         | —                                                                                           |

## Layout del monorepo (propuesto)

```text
apps/
  web/       # PWA: React, PowerSync client, vista pública de seguimiento
  api/       # Hono: comandos, endpoints online, SSE
  worker/    # BullMQ: SUNAT, notificaciones, cron
packages/
  domain/    # reglas puras, esquemas de comandos, máquinas de estado
  db/        # esquema SQL, migraciones, políticas RLS
  sync/      # Sync Streams de PowerSync, esquema local y conector
infra/
  docker-compose.yml   # postgres, powersync, redis-cache, redis-queue, s3 (SeaweedFS)
```

`packages/domain` se ejecuta en el cliente (proyección optimista) y en la API (validación autoritativa): una sola implementación de cada regla.

## Decisiones técnicas pendientes (F0)

| Tema                          | Candidatos                                                                 | Dónde se decide                                                                          |
| ----------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Motor de sync                 | **PowerSync**: go condicionado a S7 ([spike](./spikes/spike-powersync.md)) | Cierra con S7 en dispositivos reales → [ADR-001](./adr/ADR-001-local-first-powersync.md) |
| Acceso a datos en la API      | **Decidido: Drizzle** (drizzle-kit; RLS en migraciones SQL)                | Decidido 2026-12-08                                                                      |
| Hosting                       | Postgres gestionado o propio; PowerSync Cloud o autohospedado              | Antes del piloto de F2 (F0 es solo local)                                                |
| Impresión de comprobantes     | Ticketera térmica vía navegador o PDF                                      | F2                                                                                       |
| Proveedor OSE/PSE             | —                                                                          | [OQ-004](../roadmap/open-questions.md#oq-004)                                            |
| Proveedor de consulta DNI/RUC | —                                                                          | F1                                                                                       |

## Diagramas relacionados

- [c4-context.mmd](./diagrams/c4-context.mmd)
- [c4-container.mmd](./diagrams/c4-container.mmd)
- [c4-component-api.mmd](./diagrams/c4-component-api.mmd)
