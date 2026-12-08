---
id: biz-use-cases
layer: business
status: draft
phase: cross-cutting
depends_on: [biz-actors-permissions, biz-domain-modules, biz-rules]
summary: 'Casos de uso críticos UC-01..UC-14 con actor, precondición, flujo, alternos y postcondición; MVP F0-F2 marcados.'
---

# Casos de uso críticos

Actores: [actors-and-permissions](./actors-and-permissions.md). `MVP` = fases F0–F2.

| ID              | Caso                              | Actor    | Fase |
| --------------- | --------------------------------- | -------- | ---- |
| [UC-01](#uc-01) | Recibir vehículo y crear OS       | CSH      | MVP  |
| [UC-02](#uc-02) | Ejecutar OS                       | OPR      | MVP  |
| [UC-03](#uc-03) | Seguir OS y aprobar adicionales   | CUS      | MVP  |
| [UC-04](#uc-04) | Cobrar OS y emitir comprobante    | CSH      | MVP  |
| [UC-05](#uc-05) | Venta de mostrador                | CSH      | MVP  |
| [UC-06](#uc-06) | Abrir caja                        | CSH      | MVP  |
| [UC-07](#uc-07) | Cerrar caja con arqueo            | CSH      | MVP  |
| [UC-08](#uc-08) | Anular con nota de crédito        | MGR      | MVP  |
| [UC-09](#uc-09) | Operar sin conexión y sincronizar | CSH, OPR | MVP  |
| [UC-10](#uc-10) | Recibir compra                    | MGR      | F3   |
| [UC-11](#uc-11) | Conciliar stock negativo          | MGR      | F3   |
| [UC-12](#uc-12) | Marcar asistencia                 | OPR      | F4   |
| [UC-13](#uc-13) | Liquidar comisiones               | MGR      | F4   |
| [UC-14](#uc-14) | Registrar egreso                  | MGR      | F5   |

### UC-01

**Recibir vehículo y crear OS.**

- Actor: CSH, MGR u OWN [Supuesto: OQ-001](../roadmap/open-questions.md#oq-001).
- Precondición: usuario identificado en una sucursal.
- Flujo: 1) Ingresa la placa. 2) Si existe, ve el historial y las sugerencias; si no, alta rápida con cliente y tipo de vehículo. 3) Elige servicios o combos (precio según tipo). 4) Check-in: km, combustible, daños con fotos, objetos de valor, firma. 5) Confirma.
- Alternos: 2a) Cliente con RUC: consulta en línea; sin conexión se guarda el RUC y se valida al sincronizar. 3a) Sin precio para el tipo: no se agrega el ítem.
- Postcondición: OS `En cola`, token de seguimiento generado y link listo para enviar por WhatsApp.
- Reglas: [RN-005](./business-rules.md#rn-005)–[RN-009](./business-rules.md#rn-009), [RN-012](./business-rules.md#rn-012).

### UC-02

**Ejecutar OS.**

- Actor: OPR.
- Precondición: OS `En cola`; operario identificado (PIN o cuenta).
- Flujo: 1) Toma la OS o se la asignan, con bahía. 2) Pasa a `En proceso` y arranca el timer. 3) Registra consumo real y fotos. 4) Propone adicionales si encuentra alguno. 5) Pasa a `Control de calidad` y luego a `Listo`.
- Alternos: 4a) Adicional pendiente: puede seguir con lo ya aprobado; el adicional espera la aprobación.
- Postcondición: OS `Listo`; aviso al cliente.
- Reglas: [RN-011](./business-rules.md#rn-011), [RN-013](./business-rules.md#rn-013), [RN-014](./business-rules.md#rn-014). Control de calidad: cualquier OPR, CSH, MGR u OWN de la sucursal [Supuesto: OQ-016](../roadmap/open-questions.md#oq-016).

### UC-03

**Seguir OS y aprobar adicionales.**

- Actor: CUS.
- Precondición: tiene el link o QR con un token vigente.
- Flujo: 1) Abre el link: estado, ETA, fotos. 2) Si hay adicionales, ve detalle y precio. 3) Aprueba o rechaza.
- Alternos: 1a) Token vencido o inválido: mensaje genérico, sin datos.
- Postcondición: decisión registrada en la OS y visible en el tablero.
- Reglas: [RN-014](./business-rules.md#rn-014), [RN-018](./business-rules.md#rn-018). Cálculo de ETA: [Supuesto: OQ-015](../roadmap/open-questions.md#oq-015).

### UC-04

**Cobrar OS y emitir comprobante.**

- Actor: CSH.
- Precondición: OS `Listo`; sesión de caja abierta en el terminal.
- Flujo: 1) Abre la OS en el POS. 2) Elige boleta o factura e identifica al cliente. 3) Aplica descuento si corresponde. 4) Registra uno o más pagos. 5) Emite: correlativo de la serie del terminal. 6) Entrega el comprobante (impreso o por WhatsApp). 7) La OS pasa a `Entregado`.
- Alternos: 3a) Descuento sobre umbral: pide aprobación de MGR. 4a) Cliente con crédito: genera CxC. 5a) Sin conexión: se emite localmente y se encola el envío a la OSE.
- Postcondición: comprobante emitido o encolado, pagos en la caja, comisión generada (F4), stock descontado (F3).
- Reglas: [RN-015](./business-rules.md#rn-015), [RN-019](./business-rules.md#rn-019)–[RN-024](./business-rules.md#rn-024), [RN-026](./business-rules.md#rn-026).

### UC-05

**Venta de mostrador.**

- Actor: CSH.
- Precondición: sesión de caja abierta.
- Flujo: como UC-04, pasos 2–6, con productos elegidos del catálogo y sin OS.
- Postcondición: comprobante y salida de stock (F3).

### UC-06

**Abrir caja.**

- Actor: CSH.
- Precondición: el terminal no tiene sesión abierta.
- Flujo: 1) Declara el fondo de caja. 2) Confirma.
- Postcondición: sesión `Abierta`.
- Reglas: [RN-027](./business-rules.md#rn-027).

### UC-07

**Cerrar caja con arqueo.**

- Actor: CSH; MGR revisa la diferencia.
- Precondición: sesión abierta; conexión disponible; ningún comando de cobro pendiente de sincronizar en el terminal.
- Flujo: 1) Inicia el arqueo y cuenta por método de pago. 2) El sistema muestra lo esperado y la diferencia. 3) Confirma el cierre.
- Alternos: 1a) Sin conexión: no se puede cerrar; la sesión sigue abierta.
- Postcondición: sesión `Cerrada` con diferencia registrada.
- Reglas: [RN-028](./business-rules.md#rn-028), [RN-044](./business-rules.md#rn-044).

### UC-08

**Anular con nota de crédito.**

- Actor: MGR u OWN.
- Precondición: comprobante aceptado; conexión disponible.
- Flujo: 1) Elige el comprobante. 2) Indica motivo y si es total o parcial. 3) Emite la nota de crédito.
- Postcondición: nota de crédito enviada; devolución de dinero registrada en la caja si corresponde.
- Reglas: [RN-016](./business-rules.md#rn-016), [RN-025](./business-rules.md#rn-025).

### UC-09

**Operar sin conexión y sincronizar.**

- Actor: CSH, OPR (el sistema sincroniza).
- Precondición: el dispositivo sincronizó al menos una vez.
- Flujo: 1) Se pierde la conexión: la app muestra el estado offline. 2) Opera UC-01 a UC-06 normalmente. 3) Al reconectar, envía los comandos pendientes en orden. 4) El servidor los valida y aplica. 5) Los otros dispositivos reciben los cambios.
- Alternos: 4a) Comando rechazado: queda marcado en el dispositivo para revisión del MGR. 4b) Stock negativo: alerta de conciliación.
- Postcondición: dispositivos y servidor consistentes, sin duplicados.
- Diseño: [offline-sync-design](../architecture/offline-sync-design.md). Reglas: [RN-033](./business-rules.md#rn-033), [RN-044](./business-rules.md#rn-044).

### UC-10

**Recibir compra.**

- Actor: MGR.
- Flujo: 1) Selecciona la orden de compra o registra la recepción directa. 2) Ingresa cantidades, presentaciones y costos. 3) Registra la factura del proveedor.
- Postcondición: entrada en el kardex, costo promedio recalculado, CxP creada.
- Reglas: [RN-030](./business-rules.md#rn-030)–[RN-032](./business-rules.md#rn-032).

### UC-11

**Conciliar stock negativo.**

- Actor: MGR.
- Precondición: alerta de stock negativo.
- Flujo: 1) Revisa los movimientos que causaron el negativo. 2) Registra una recepción faltante o un ajuste con motivo.
- Postcondición: stock no negativo; alerta cerrada.
- Reglas: [RN-033](./business-rules.md#rn-033), [RN-034](./business-rules.md#rn-034).

### UC-12

**Marcar asistencia.**

- Actor: OPR, CSH, MGR.
- Flujo: 1) Elige entrada o salida. 2) Valida según el método de la sucursal (QR, geocerca o selfie). 3) Confirma.
- Postcondición: marcación registrada; el panel en vivo se actualiza.
- Reglas: [RN-042](./business-rules.md#rn-042), [RN-043](./business-rules.md#rn-043).

### UC-13

**Liquidar comisiones.**

- Actor: MGR.
- Flujo: 1) Elige el periodo. 2) Revisa comisiones, propinas y adelantos por colaborador. 3) Confirma la liquidación.
- Postcondición: liquidación cerrada y egreso registrado en finanzas.
- Reglas: [RN-038](./business-rules.md#rn-038), [RN-039](./business-rules.md#rn-039).

### UC-14

**Registrar egreso.**

- Actor: MGR u OWN.
- Flujo: 1) Ingresa categoría, sucursal, fecha, monto y, opcionalmente, el comprobante del proveedor. 2) Lo marca como recurrente si aplica.
- Postcondición: el egreso aparece en el estado de resultados.
- Reglas: [RN-037](./business-rules.md#rn-037).

## Diagramas relacionados

- [uml-use-cases.mmd](./diagrams/uml-use-cases.mmd)
- [bpmn-to-be-service-order.mmd](./diagrams/bpmn-to-be-service-order.mmd)
- [flow-pos-cash-register.mmd](./diagrams/flow-pos-cash-register.mmd)
- [flow-inventory-kardex.mmd](./diagrams/flow-inventory-kardex.mmd)
