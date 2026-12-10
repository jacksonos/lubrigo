---
id: adr-003
layer: architecture
status: draft
phase: F2
depends_on: [adr-002, biz-rules]
summary: 'Series SUNAT exclusivas por terminal para numerar comprobantes offline sin choques; envío encolado a la OSE/PSE dentro del plazo legal.'
---

# ADR-003: Series SUNAT por terminal

- **Estado:** Propuesto; implementado en F2 con proveedor simulado ([Supuesto: OQ-004](../../roadmap/open-questions.md#oq-004)).
- **Fecha:** 2026-12-08

## Contexto

- Perú exige comprobantes electrónicos con serie y correlativo sin huecos ni repeticiones ([RN-023](../../business/business-rules.md#rn-023), [RN-024](../../business/business-rules.md#rn-024)).
- El cobro con boleta debe funcionar offline ([RN-044](../../business/business-rules.md#rn-044)).
- Si dos cajas comparten serie y numeran offline, los correlativos chocan.
- Se emite vía OSE/PSE por API, no directo a SUNAT.

## Decisión

- Cada terminal recibe series exclusivas por tipo: `B###` boleta, `F###` factura, y series de nota de crédito con la letra del comprobante afectado.
- La asignación de series es online, la hace OWN y usa un lock ([redis-strategy](../redis-strategy.md#locks)) más unicidad en Postgres.
- El terminal guarda localmente el último correlativo de cada serie y numera offline (+1) en la misma transacción que la venta.
- La fecha de emisión es el `clientTs` de la venta.
- La API valida al subir que el correlativo sea exactamente el último + 1. Un hueco o repetición se rechaza y alerta a OWN.
- El envío a la OSE/PSE va por outbox y BullMQ (`sunat-send`), con reintentos ([ADR-004](./ADR-004-redis-ephemeral-and-queues.md)).
- `sunat-deadline-monitor` alerta cuando un comprobante pendiente se acerca al plazo legal ([RN-026](../../business/business-rules.md#rn-026)).
- Las notas de crédito y bajas son online y se numeran en el servidor.
- Mientras el comprobante no está aceptado, se entrega una representación impresa con su estado.

## Consecuencias

- \+ Cero choques de numeración offline.
- \+ Trazabilidad por terminal (qué caja emitió qué).
- − Más series que administrar; reasignar una serie si se pierde o reemplaza un terminal.
- − Si un terminal se pierde con comprobantes sin subir, quedan huecos. Hay que documentar el procedimiento (anulación o baja según la normativa) e incluirlo en las preguntas a la OSE.
- − Un comprobante emitido offline puede resultar rechazado al enviarse: flujo de corrección en [state-sunat-document.mmd](../diagrams/state-sunat-document.mmd).

## Supuestos aplicados (verificar con la OSE/PSE antes de producción)

[Supuesto: OQ-013](../../roadmap/open-questions.md#oq-013): plazo de 3 días con alerta 24 h antes, boletas con envío individual, DNI desde S/ 700, el rechazo consume el correlativo y la corrección usa uno nuevo. Todos son configurables por tenant.

## Venta rechazada por el servidor (decisión 2026-12-10)

El terminal entrega el comprobante al cliente antes de sincronizar, así que su número ya existe en papel. Si la API rechaza la venta (pagos, documento, descuento, crédito, sesión), **el correlativo se consume igual**: se guarda un comprobante `voided` con el motivo y se crea una alerta crítica para que el MGR gestione la baja o la nota de crédito. Así la serie nunca queda bloqueada y el siguiente número del terminal sigue siendo válido.

Una venta con hora del dispositivo anterior al cierre de su caja se acepta en esa sesión cerrada y genera una alerta de diferencia (la venta no se pierde).

## Alternativas consideradas

| Alternativa                                            | Motivo para descartarla                                                      |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Serie única por sucursal con numeración en el servidor | La boleta no funciona offline                                                |
| Reserva de bloques de correlativos por dispositivo     | Deja huecos al no consumir el bloque completo                                |
| Emitir el comprobante recién al reconectar             | El cliente se va sin comprobante; incumple la entrega al momento de la venta |

## Relacionados

- [seq-pos-sunat-queue.mmd](../diagrams/seq-pos-sunat-queue.mmd) · [flow-pos-cash-register.mmd](../../business/diagrams/flow-pos-cash-register.mmd)
