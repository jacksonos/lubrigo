---
id: roadmap-open-questions
layer: roadmap
status: draft
phase: cross-cutting
depends_on: [biz-rules, biz-domain-modules]
summary: 'Preguntas abiertas OQ-001..OQ-018: módulo, decisión que bloquean y a quién se valida. No inventar respuestas.'
---

# Preguntas abiertas

Estado al 2026-12-08: todas las preguntas tienen un **supuesto** decidido por el equipo técnico para poder avanzar. Un supuesto se implementa, pero se revisa cuando haya pruebas con negocios reales. Los lugares que dependen de uno lo enlazan como `[Supuesto: OQ-XXX]`.

Al validar una pregunta: cambiar su estado a `Validada` con fecha y fuente, actualizar la RN o el ADR que la usa y ajustar el código.

Origen: `vision` = sección 6 de [vision.md](../vision.md); `gap` = hueco detectado al detallar.
Validar con: `negocio` (dueños de talleres), `OSE` (proveedor de facturación), `normativa` (verificación legal o tributaria), `técnico` (spike o medición).

| ID                | Pregunta                                         | Origen | Afecta                  | Validar con        | Estado                                   |
| ----------------- | ------------------------------------------------ | ------ | ----------------------- | ------------------ | ---------------------------------------- |
| [OQ-001](#oq-001) | Operarios: ¿móvil propio o tablet compartida?    | vision | Actores, PIN, UC-01     | negocio            | Supuesto                                 |
| [OQ-002](#oq-002) | Modelo y reparto de comisiones                   | vision | RN-038, M-12            | negocio            | Supuesto                                 |
| [OQ-003](#oq-003) | Aceite a granel; lotes y vencimientos            | vision | RN-032, M-10            | negocio            | Supuesto                                 |
| [OQ-004](#oq-004) | OSE/PSE actual; emisión offline hoy              | vision | M-07, ADR-003           | negocio, OSE       | Supuesto                                 |
| [OQ-005](#oq-005) | Flotas o empresas a crédito                      | vision | RN-036, M-09            | negocio            | Supuesto                                 |
| [OQ-006](#oq-006) | Modalidad del lavado y espera en local           | vision | M-04, modo TV, M-16     | negocio            | Supuesto                                 |
| [OQ-007](#oq-007) | Frecuencia y duración de las caídas de internet  | vision | Límites offline         | negocio, técnico   | Supuesto                                 |
| [OQ-008](#oq-008) | Modelo de precio del SaaS                        | vision | F6                      | negocio            | Supuesto                                 |
| [OQ-009](#oq-009) | Consumo ya registrado al cancelar una OS         | gap    | RN-017                  | negocio            | Supuesto                                 |
| [OQ-010](#oq-010) | Stock negativo con conexión                      | gap    | RN-033                  | negocio            | Supuesto                                 |
| [OQ-011](#oq-011) | Vigencia del link de seguimiento tras la entrega | gap    | RN-018                  | negocio            | Supuesto                                 |
| [OQ-012](#oq-012) | Ítems inafectos o exonerados de IGV              | gap    | RN-003                  | negocio, normativa | Supuesto                                 |
| [OQ-013](#oq-013) | Plazos y reglas SUNAT vigentes                   | gap    | RN-022, RN-026, ADR-003 | normativa, OSE     | Supuesto (verificar antes de producción) |
| [OQ-014](#oq-014) | Definición de las métricas de monitoreo          | gap    | M-13                    | negocio            | Supuesto                                 |
| [OQ-015](#oq-015) | Cálculo del ETA y umbral de demora               | gap    | M-04, M-05              | negocio            | Supuesto                                 |
| [OQ-016](#oq-016) | Quién hace el control de calidad                 | gap    | Matriz RBAC, UC-02      | negocio            | Supuesto                                 |
| [OQ-017](#oq-017) | ¿El piloto necesita stock antes de F3?           | gap    | Orden F2/F3             | negocio            | Supuesto                                 |
| [OQ-018](#oq-018) | Umbral de descuento sin aprobación               | gap    | RN-019                  | negocio            | Supuesto                                 |

### OQ-001

¿Cuántos operarios tienen móvil propio y cuántos usarían una tablet compartida? ¿El operario hace la recepción?
**Supuesto:** la sucursal trabaja con tablet compartida y cada operario se identifica con PIN. Un operario también puede tener cuenta propia (email) para usar su móvil. La recepción la hace CSH, MGR u OWN; el operario no hace check-in en el MVP.

### OQ-002

¿Comisión por servicio, porcentaje de la venta o mixta? ¿Se reparte? ¿Incluye productos?
**Supuesto:** regla por servicio, porcentaje del precio de la línea sin IGV o monto fijo. Si hay varios operarios asignados, se reparte en partes iguales. Los productos no generan comisión.

### OQ-003

¿Venden aceite a granel? ¿Manejan lotes o vencimientos?
**Supuesto:** sí se vende a granel (producto fraccionable con presentaciones). No hay control de lotes ni vencimientos.

### OQ-004

¿Qué OSE/PSE usan hoy? ¿Emiten boletas sin conexión? ¿Exige certificado propio?
**Supuesto:** integración detrás de un adaptador `BillingProvider`. En desarrollo y pruebas se usa un proveedor simulado. El primer PSE real se conecta cuando haya credenciales; el PSE gestiona el certificado digital. Hoy nadie emite offline: lo resuelve [ADR-003](../architecture/adr/ADR-003-sunat-series-per-terminal.md).

### OQ-005

¿Atienden flotas o empresas a crédito? ¿Con qué límite y plazo?
**Supuesto:** sí. Cada cliente con crédito tiene límite en soles y plazo en días (por defecto 30). Se puede entregar el vehículo sin pagar si la deuda resultante no supera el límite.

### OQ-006

¿El lavado es por turno, de corrido o con cita? ¿Los clientes esperan en el local?
**Supuesto:** atención por orden de llegada (cola FIFO por sucursal) y clientes que esperan en el local, por eso el modo TV va en F1. Las citas quedan para F7.

### OQ-007

¿Qué tan seguido se cae el internet y por cuánto tiempo?
**Supuesto:** caídas de hasta 8 horas. Una sesión offline dura como máximo 72 horas antes de exigir reautenticación. Los dispositivos reciben las OS abiertas y las de los últimos 30 días.

### OQ-008

¿Precio del SaaS por sucursal, por usuario o por volumen de OS?
**Supuesto:** suscripción mensual por sucursal, con planes que limitan número de sucursales y usuarios.

### OQ-009

Al cancelar una OS con consumo ya registrado, ¿qué pasa con ese consumo?
**Supuesto:** el consumo registrado queda como salida de stock con motivo "OS cancelada". Si el producto se recuperó, MGR lo devuelve con un ajuste.

### OQ-010

Con conexión, ¿se bloquea la venta sin stock?
**Supuesto:** no. Igual que offline: se permite el negativo y se genera alerta de conciliación. Así el comportamiento no cambia según la red.

### OQ-011

¿Cuántos días sigue activo el link de seguimiento después de la entrega?
**Supuesto:** 7 días.

### OQ-012

¿Venden ítems inafectos o exonerados de IGV? ¿Precios con IGV incluido?
**Supuesto:** todos los ítems son gravados con IGV 18% y los precios de catálogo incluyen IGV. Inafectos y exonerados no se soportan en el MVP.

### OQ-013

Verificación normativa (con la OSE elegida). **Supuestos, configurables por tenant, a verificar antes de producción:**

1. Plazo de envío: 3 días calendario desde la emisión, para facturas y boletas. Alerta 24 horas antes del vencimiento.
2. Boletas: envío individual (no resumen diario).
3. Boleta sin identificar al cliente: hasta S/ 700; desde ese monto se exige DNI.
4. Un comprobante rechazado consume su correlativo; la corrección se emite con un correlativo nuevo.
5. Terminal perdido con comprobantes sin enviar: el OWN registra el incidente y los correlativos faltantes se informan como baja según el procedimiento del proveedor.

### OQ-014

¿Qué es "tiempo ocioso"? ¿Qué métricas de productividad?
**Supuesto:** tiempo ocioso = tiempo con marcación de entrada y sin ninguna OS `En proceso` asignada. Métricas por operario y periodo: OS completadas, tiempo promedio por servicio, minutos ociosos y monto vendido en sus servicios.

### OQ-015

¿Cómo se estima el ETA? ¿Desde cuándo una OS está demorada?
**Supuesto:** cada servicio tiene minutos estándar en el catálogo. ETA = minutos de las OS delante en la cola ÷ bahías activas + minutos de la propia OS. Una OS está demorada si espera en cola más de 30 minutos o si su tiempo `En proceso` supera 1,5 veces sus minutos estándar.

### OQ-016

¿Quién hace el control de calidad?
**Supuesto:** cualquier OPR, CSH, MGR u OWN de la sucursal. Se registra quién lo hizo. No se exige que sea distinto del ejecutor.

### OQ-017

`vision.md` dice que al cerrar la OS se descuenta stock, pero el inventario llega en F3. ¿El piloto necesita stock desde el día uno?
**Supuesto:** se mantiene el orden. Desde F1 la OS registra el consumo real; al activar F3, ese consumo se convierte en movimientos de kardex con una migración de backfill.

### OQ-018

¿Qué descuento puede dar el cajero sin aprobación?
**Supuesto:** hasta 10% del total, configurable por tenant.
