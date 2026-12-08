---
id: adr-004
layer: architecture
status: draft
phase: F0
depends_on: [adr-002]
summary: 'Redis como capa efímera (caché, rate limit, locks, pub/sub) y BullMQ para colas, en dos instancias, con outbox en Postgres como garantía.'
---

# ADR-004: Redis efímero y colas

- **Estado:** Propuesto.
- **Fecha:** 2026-12-08

## Contexto

- El equipo pidió Redis para el manejo de caché del servidor.
- Hacen falta jobs con reintentos (envío a la OSE/PSE, recordatorios), rate limiting, locks entre instancias de la API y difusión de eventos para el SSE del seguimiento público.
- La facturación no puede perder trabajos: un comprobante no enviado tiene consecuencias tributarias.
- BullMQ exige `maxmemory-policy noeviction`; una caché necesita poder desalojar.

## Decisión

- Redis nunca es la fuente de verdad: todo lo que guarda se puede reconstruir desde Postgres.
- Dos instancias:
  - `redis-cache` (`allkeys-lru`, sin persistencia): caché, rate limiting, locks y pub/sub.
  - `redis-queue` (`noeviction`, AOF): BullMQ.
- Namespace obligatorio por tenant y versión de caché ([redis-strategy](../redis-strategy.md#namespaces)).
- **Outbox**: los efectos externos se insertan en `outbox` en la misma transacción del comando y un dispatcher los publica en BullMQ. `jobId` = ID de la entidad, para que no haya duplicados.
- Fallback: si Redis cae, la API lee de Postgres, el SSE pasa a polling y el outbox acumula hasta que Redis vuelva.
- Se reemplaza la cola sobre Postgres (pg-boss) de `vision.md` por BullMQ, al haber Redis en el stack.

## Consecuencias

- \+ Menos carga en Postgres para lecturas calientes y para la vista pública.
- \+ Reintentos, backoff, cron y visibilidad de jobs ya resueltos por BullMQ.
- \+ El outbox asegura que ningún comprobante se pierda por una caída de Redis.
- − Dos servicios más que operar y monitorear.
- − La invalidación de caché exige disciplina: toda escritura que afecte un recurso cacheado lo invalida (lo cubren tests).
- − El outbox agrega un dispatcher y su monitoreo (antigüedad de la cola).

## Alternativas consideradas

| Alternativa                                    | Motivo para descartarla                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| Una sola instancia de Redis                    | Las políticas de memoria de caché y cola son incompatibles                          |
| pg-boss sin Redis                              | Válido, pero no cubre caché, pub/sub ni rate limiting; habría que sumar Redis igual |
| Encolar en BullMQ directo desde la transacción | Si Redis falla después del commit, se pierde el job                                 |
| Caché en memoria por instancia                 | No se comparte entre instancias y la invalidación es inconsistente                  |

## Validación

Tests de [redis-strategy](../redis-strategy.md#pruebas-exigidas).

## Relacionados

- [seq-pos-sunat-queue.mmd](../diagrams/seq-pos-sunat-queue.mmd) · [seq-checkin-to-tracking.mmd](../diagrams/seq-checkin-to-tracking.mmd)
