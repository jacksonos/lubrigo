---
id: adr-001
layer: architecture
status: draft
phase: F0
depends_on: []
summary: 'Local-first: SQLite en el navegador sincronizado con PostgreSQL por PowerSync. Go condicionado a S7 (dispositivos reales).'
---

# ADR-001: Local-first con PowerSync

- **Estado:** Go condicionado. El [spike](../spikes/spike-powersync.md) validó S1–S6; pasa a Aceptado cuando S7 confirme Safari iPad y Chrome Android.
- **Fecha:** 2026-12-08

## Contexto

- El taller debe operar sin internet: recibir vehículos, ejecutar OS y cobrar con boleta ([RN-044](../../business/business-rules.md#rn-044)).
- Varios dispositivos de una sucursal deben ver los cambios en tiempo real (tablero, modo TV).
- Es un SaaS multi-tenant sobre PostgreSQL con RLS ([multitenancy-security](../multitenancy-security.md)).
- Un PWA con solo caché HTTP (service worker) no permite consultar ni escribir datos relacionales offline.

## Decisión

- BD local SQLite (WASM sobre OPFS) en cada dispositivo como fuente de lectura de la UI.
- PowerSync replica Postgres → SQLite por buckets de tenant y de sucursal, y lleva la cola de subida.
- Las escrituras pasan por la API, que valida ([ADR-002](./ADR-002-command-event-writes.md)).
- Postgres es la única fuente de verdad.

## Consecuencias

- \+ Operación offline completa y consultas locales rápidas.
- \+ Tiempo real interno sin construir WebSockets propios.
- \+ Postgres sigue siendo el centro: RLS, SQL y reportes normales.
- − Un servicio más que operar (PowerSync) y Postgres con replicación lógica (`wal_level=logical`).
- − El aislamiento en el sync depende de los Sync Streams, no de RLS: requiere tests propios.
- − Depender de un producto concreto. Se mitiga con el modelo de comandos (ADR-002), que es independiente del motor.

## Alternativas consideradas

| Alternativa             | Motivo para no elegirla (por ahora)                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| ElectricSQL             | Candidata válida; se compara en el spike                                                    |
| Zero (Rocicorp)         | Modelo de mutaciones en servidor atractivo; madurez y soporte offline a evaluar en el spike |
| IndexedDB + sync propio | Alto costo de construir y mantener la detección de cambios y los checkpoints                |
| Firebase / Firestore    | Sin SQL relacional ni RLS; difícil para reportes y para SUNAT                               |
| Online-only + caché     | No cumple el requisito offline crítico                                                      |

## Validación (spike F0)

- Una OS creada offline en la tablet A aparece en la tablet B y en Postgres tras reconectar, sin duplicados.
- Los Sync Streams aíslan tenants y sucursales (test negativo).
- El checkpoint no pisa comandos pendientes de subir.
- Tamaño de la BD local y tiempo de sincronización inicial con datos realistas de una sucursal.

## Relacionados

- [offline-sync-design](../offline-sync-design.md) · [tech-stack](../tech-stack.md) · [seq-offline-sync.mmd](../diagrams/seq-offline-sync.mmd)
