---
id: adr-002
layer: architecture
status: draft
phase: F0
depends_on: [adr-001]
summary: 'Escrituras como comandos inmutables e idempotentes (UUIDv7), validados por la API con reglas compartidas; nada de sobrescribir filas.'
---

# ADR-002: Escrituras como comandos

- **Estado:** Propuesto.
- **Fecha:** 2026-12-08

## Contexto

- Varios dispositivos escriben offline sobre los mismos datos (OS, caja, stock).
- Sincronizar filas con "último en escribir gana" corrompe dinero y stock: dos pagos offline sobre el mismo total terminan en uno.
- Las reglas de negocio ([business-rules](../../business/business-rules.md)) deben validarse en el servidor con el estado real.

## Decisión

- Cada acción del usuario es un **comando** inmutable: `{ id, type, version, payload, tenantId, branchId, deviceId, actorId, clientTs, deviceSeq }`.
- El ID es UUIDv7 generado en el cliente: ordenable en el tiempo y único sin coordinación.
- El cliente aplica una proyección optimista en la misma transacción local y sube solo el comando.
- La API aplica cada comando en una transacción y lo registra en `command_log` (PK = ID del comando). Reprocesar un ID devuelve el resultado anterior (idempotencia).
- Dinero y stock solo se modifican con comandos aditivos (movimientos), nunca fijando un valor.
- Esquemas, máquinas de estado y reglas viven en `packages/domain` y los usan el cliente y la API.
- Los efectos externos (SUNAT, notificaciones) se publican por el outbox ([ADR-004](./ADR-004-redis-ephemeral-and-queues.md)).

## Consecuencias

- \+ Conflictos resueltos por reglas de negocio, no por timestamps.
- \+ Auditoría completa gratis (`command_log` + `actorId`), alineada con [RN-004](../../business/business-rules.md#rn-004).
- \+ Reintentos seguros desde redes inestables.
- − Más diseño por cada caso de uso (un comando y su proyección).
- − El cliente puede mostrar un estado optimista que luego se rechaza: hace falta UX para comandos rechazados.
- − Versionar comandos: la API acepta N y N-1.

## Alternativas consideradas

| Alternativa             | Motivo para descartarla                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| Sync de filas con LWW   | Pierde pagos y movimientos concurrentes                                                   |
| CRDT                    | Excesivo para un dominio con reglas centrales (correlativos, caja)                        |
| Event sourcing completo | El estado se guarda en tablas normales; `command_log` basta para auditoría e idempotencia |

## Validación

- Test: el mismo lote enviado dos veces produce el mismo estado.
- Test: dos `RegisterPayment` offline sobre una OS suman ambos.
- Test: una transición inválida se rechaza con un código, vuelve al dispositivo por su stream de `command_log` y la proyección se revierte.

## Relacionados

- [offline-sync-design](../offline-sync-design.md) · [seq-offline-sync.mmd](../diagrams/seq-offline-sync.mmd)
