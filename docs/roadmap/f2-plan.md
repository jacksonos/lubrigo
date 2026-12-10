---
id: roadmap-f2-plan
layer: roadmap
status: draft
phase: F2
depends_on: [roadmap-phases, adr-002, adr-003, adr-004, biz-rules]
summary: 'Plan de ejecución de F2 (cobro): esquema, comandos offline de caja y venta, rutas online, worker SUNAT, UI de POS y caja, pruebas.'
---

# Plan de la Fase 2: Cobro

Alcance y criterios: [phases.md](./phases.md#f2). Reglas: [RN-015](../business/business-rules.md#rn-015), [RN-019](../business/business-rules.md#rn-019) a [RN-029](../business/business-rules.md#rn-029), [RN-036](../business/business-rules.md#rn-036), [RN-044](../business/business-rules.md#rn-044). Decisión de numeración: [ADR-003](../architecture/adr/ADR-003-sunat-series-per-terminal.md). Diagramas: [flow-pos-cash-register](../business/diagrams/flow-pos-cash-register.mmd), [state-sunat-document](../architecture/diagrams/state-sunat-document.mmd), [state-cash-session](../architecture/diagrams/state-cash-session.mmd), [seq-pos-sunat-queue](../architecture/diagrams/seq-pos-sunat-queue.mmd).

## Decisiones

| Tema                   | Decisión                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Qué es offline         | Abrir caja, movimientos de caja, vender y emitir boleta o factura (numeración local).                                                                                                            |
| Qué es online          | Cerrar caja con arqueo, notas de crédito, asignar series ([RN-044](../business/business-rules.md#rn-044)).                                                                                       |
| Terminal               | La caja es el `terminal` vinculado al dispositivo (`terminal.device_id`). Sin terminal vinculado no se cobra.                                                                                    |
| Numeración             | Series de boleta y factura exclusivas del terminal; el dispositivo usa `last_number + 1` y la API exige exactamente eso (`SERIES_GAP`). Las notas de crédito se numeran en el servidor (online). |
| Descuento sobre umbral | Lo aprueba OWN o MGR: un usuario con ese rol en la sucursal o un colaborador MGR identificado con PIN en el dispositivo (`discountApprovedBy`).                                                  |
| Entrega de la OS       | `CreateSale` con `orderId` pasa la OS de `ready` a `delivered` en la misma transacción. Guarda de entrega: la OS tiene una venta completada (pagada o a crédito).                                |
| Crédito                | `customer_credit_line` (límite y plazo) y `account_receivable`. La venta a crédito es válida si la deuda abierta + total ≤ límite.                                                               |
| Proveedor              | `BillingProvider` simulado (`MockBillingProvider`, total S/ 0.13 rechaza). El worker reintenta errores transitorios con backoff.                                                                 |
| Representación impresa | Vista imprimible en la PWA desde datos locales, con estado SUNAT; PDF del proveedor después.                                                                                                     |
| Dinero                 | Céntimos enteros. Totales con `totals()` de `packages/domain`.                                                                                                                                   |

## Tareas

### T1. Esquema y sync

- Tablas (todas con `tenant_id`, `branch_id` cuando aplica, `sync_active` en las de venta):
  `document_series`, `cash_session`, `cash_movement`, `sale`, `sale_line`, `payment`, `electronic_document`, `customer_credit_line`, `account_receivable`.
- `post-migrate.sql`: agregarlas a la lista `synced` (salvo `account_receivable`, también sincronizada para ver deuda) y crear la función definer `sunat_pending_near_deadline(p_hours int)` para el monitor.
- `packages/sync`: streams por sucursal y tablas locales equivalentes.

### T2. Comandos offline (API)

`OpenCashSession`, `RegisterCashMovement`, `CreateSale` (valida sesión abierta del terminal del dispositivo, pagos = total salvo vuelto en efectivo, RUC para factura, DNI desde el umbral, descuento con aprobación, correlativo exacto, crédito; inserta documento `queued` y outbox `sunat-send`), guarda de entrega registrada en `deliveryGuards`.

### T3. Rutas online y worker (API + worker)

- `POST /api/pos/cash-sessions/:id/close` (arqueo por método, diferencia, lock Redis).
- `POST /api/pos/credit-notes` (online, serie de NC del terminal numerada en el servidor con lock, outbox).
- `POST /api/admin/series` (OWN; series únicas por tenant).
- Worker `sunat-send` (estados `sending` → `accepted`/`observed`/`rejected`; transitorio = reintento; rechazo = alerta) y `sunat-deadline-monitor` (cada 15 min, alerta 24 h antes del plazo).

### T4. UI

- `/pos`: terminal y sesión de caja, carrito desde OS lista o venta de mostrador, cliente y tipo de comprobante, descuento con aprobación por PIN, pagos mixtos con vuelto, emisión offline, vista imprimible.
- `/cash`: resumen esperado por método, movimientos, cierre con arqueo (online y sin comandos pendientes).
- `/documents`: comprobantes con estado SUNAT, nota de crédito (online).
- Botón "Cobrar" en la OS lista; series por terminal en Sucursal.

### T5. Pruebas

- API: correlativo exacto y hueco rechazado; dos terminales sin choque; pagos que no cuadran; factura sin RUC; descuento sin aprobación; crédito sobre el límite; cierre de caja con diferencia; reintento transitorio del worker hasta aceptar.
- E2E: AC-F2-01 (boleta offline aceptada al reconectar), AC-F2-02 (dos terminales offline), AC-F2-04 (cierre bloqueado sin conexión).
