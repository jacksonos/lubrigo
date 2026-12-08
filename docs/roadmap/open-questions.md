---
id: roadmap-open-questions
layer: roadmap
status: draft
phase: cross-cutting
depends_on: [biz-rules, biz-domain-modules]
summary: "Preguntas abiertas OQ-001..OQ-018: módulo, decisión que bloquean y a quién se valida. No inventar respuestas."
---

# Preguntas abiertas

Regla: lo que dependa de una OQ se marca `[TBD: OQ-XXX]` y no se implementa hasta resolverla. Al resolverla: anotar la respuesta y la fecha aquí, actualizar la RN o el ADR afectado y quitar el `TBD`.

Origen: `vision` = sección 6 de [vision.md](../vision.md); `gap` = hueco detectado al detallar.
Validar con: `negocio` (dueños de talleres), `OSE` (proveedor de facturación), `normativa` (verificación legal o tributaria), `técnico` (spike o medición).

| ID | Pregunta | Origen | Bloquea | Validar con | Estado |
|---|---|---|---|---|---|
| [OQ-001](#oq-001) | Operarios: ¿móvil propio o tablet compartida? | vision | Actores, PIN, UC-01 | negocio | Abierta |
| [OQ-002](#oq-002) | Modelo y reparto de comisiones | vision | RN-038, M-12 | negocio | Abierta |
| [OQ-003](#oq-003) | Aceite a granel; lotes y vencimientos | vision | RN-032, M-10 | negocio | Abierta |
| [OQ-004](#oq-004) | OSE/PSE actual; emisión offline hoy | vision | M-07, ADR-003 | negocio, OSE | Abierta |
| [OQ-005](#oq-005) | Flotas o empresas a crédito | vision | RN-036, M-09 | negocio | Abierta |
| [OQ-006](#oq-006) | Modalidad del lavado y espera en local | vision | M-04, modo TV, M-16 | negocio | Abierta |
| [OQ-007](#oq-007) | Frecuencia y duración de las caídas de internet | vision | Límites offline | negocio, técnico | Abierta |
| [OQ-008](#oq-008) | Modelo de precio del SaaS | vision | F6 | negocio | Abierta |
| [OQ-009](#oq-009) | Consumo ya registrado al cancelar una OS | gap | RN-017 | negocio | Abierta |
| [OQ-010](#oq-010) | Stock negativo con conexión | gap | RN-033 | negocio | Abierta |
| [OQ-011](#oq-011) | Vigencia del link de seguimiento tras la entrega | gap | RN-018 | negocio | Abierta |
| [OQ-012](#oq-012) | Ítems inafectos o exonerados de IGV | gap | RN-003 | negocio, normativa | Abierta |
| [OQ-013](#oq-013) | Plazos y reglas SUNAT vigentes | gap | RN-022, RN-026, ADR-003 | normativa, OSE | Abierta |
| [OQ-014](#oq-014) | Definición de las métricas de monitoreo | gap | M-13 | negocio | Abierta |
| [OQ-015](#oq-015) | Cálculo del ETA y umbral de demora | gap | M-04, M-05 | negocio | Abierta |
| [OQ-016](#oq-016) | Quién hace el control de calidad | gap | Matriz RBAC, UC-02 | negocio | Abierta |
| [OQ-017](#oq-017) | ¿El piloto necesita stock antes de F3? | gap | Orden F2/F3 | negocio | Abierta |
| [OQ-018](#oq-018) | Umbral de descuento sin aprobación | gap | RN-019 | negocio | Abierta |

### OQ-001
¿Cuántos operarios tienen móvil propio y cuántos usarían una tablet compartida? ¿El operario hace la recepción?
Impacto: modo de identificación por defecto, permisos del OPR en [actors-and-permissions](../business/actors-and-permissions.md), tamaño de los buckets por dispositivo.

### OQ-002
¿Comisión por servicio, porcentaje de la venta o mixta? ¿Se reparte entre varios operarios y cómo (partes iguales, porcentaje por rol)? ¿Incluye productos?
Impacto: [RN-038](../business/business-rules.md#rn-038), `COMMISSION_RULE.split_mode`.

### OQ-003
¿Venden aceite a granel? ¿Manejan lotes o vencimientos de insumos?
Impacto: [RN-032](../business/business-rules.md#rn-032); si hay lotes, se agrega `lot` a `STOCK_MOVEMENT`.

### OQ-004
¿Qué OSE/PSE usan hoy? ¿Emiten boletas sin conexión hoy? ¿El proveedor exige certificado digital propio del tenant?
Impacto: integración de M-07, gestión de secretos ([multitenancy-security](../architecture/multitenancy-security.md#secretos-e-integraciones)), [ADR-003](../architecture/adr/ADR-003-sunat-series-per-terminal.md).

### OQ-005
¿Atienden flotas o empresas a crédito? ¿Con qué límite y plazo? ¿Se entrega el vehículo antes de pagar?
Impacto: [RN-015](../business/business-rules.md#rn-015), [RN-036](../business/business-rules.md#rn-036), `CUSTOMER_CREDIT_LINE`.

### OQ-006
¿El lavado es por turno, de corrido o con cita? ¿Los clientes esperan en el local?
Impacto: prioridad del modo TV, orden de la cola, adelantar citas (M-16).

### OQ-007
¿Qué tan seguido se cae el internet y por cuánto tiempo?
Impacto: duración máxima de la sesión offline ([multitenancy-security](../architecture/multitenancy-security.md#sesión-offline)), ventana de días en los buckets, riesgo de plazos SUNAT.

### OQ-008
¿Precio del SaaS por sucursal, por usuario o por volumen de OS?
Impacto: F6, límites por plan.

### OQ-009
Al cancelar una OS con consumo ya registrado, ¿ese consumo vuelve al stock, queda como merma o lo decide el MGR?
Impacto: [RN-017](../business/business-rules.md#rn-017), movimientos de F3.

### OQ-010
Con conexión, ¿se bloquea la venta sin stock o se permite el negativo con alerta, igual que offline?
Impacto: [RN-033](../business/business-rules.md#rn-033).

### OQ-011
¿Cuántos días sigue activo el link de seguimiento después de la entrega?
Impacto: [RN-018](../business/business-rules.md#rn-018), TTL del snapshot en [redis-strategy](../architecture/redis-strategy.md#caché).

### OQ-012
¿Venden ítems inafectos o exonerados de IGV? ¿Siempre muestran precios con IGV incluido?
Impacto: [RN-003](../business/business-rules.md#rn-003), cálculo en `packages/domain`.

### OQ-013
Verificación normativa (con la OSE elegida):
1. Plazo vigente de envío de facturas y boletas.
2. Modalidad para boletas: envío individual o resumen diario.
3. Monto límite de boleta sin identificar al cliente.
4. Tratamiento del correlativo de un comprobante rechazado.
5. Procedimiento si se pierde un terminal con comprobantes sin enviar.

Impacto: [RN-022](../business/business-rules.md#rn-022), [RN-026](../business/business-rules.md#rn-026), [ADR-003](../architecture/adr/ADR-003-sunat-series-per-terminal.md), [state-sunat-document.mmd](../architecture/diagrams/state-sunat-document.mmd).

### OQ-014
¿Qué es "tiempo ocioso" (presente sin OS, o también en OS en espera)? ¿Qué métricas de productividad quieren ver?
Impacto: M-13, [glosario](../business/glossary.md#personal).

### OQ-015
¿Cómo se estima el ETA (tiempo estándar por servicio, cola actual)? ¿Desde cuántos minutos una OS se considera demorada?
Impacto: M-04, M-05, [UC-03](../business/use-cases.md#uc-03).

### OQ-016
¿Quién hace el control de calidad: el mismo operario, otro operario o el encargado?
Impacto: matriz RBAC, transición `PassQC`.

### OQ-017
`vision.md` dice que al cerrar la OS se descuenta stock, pero el inventario llega en F3. ¿El piloto necesita stock desde el día uno?
Impacto: orden F2/F3 en [phases](./phases.md#riesgo-de-secuencia).

### OQ-018
¿Qué porcentaje o monto de descuento puede dar el cajero sin aprobación?
Impacto: [RN-019](../business/business-rules.md#rn-019).
