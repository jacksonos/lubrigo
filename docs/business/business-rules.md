---
id: biz-rules
layer: business
status: draft
phase: cross-cutting
depends_on: [biz-glossary, biz-actors-permissions]
summary: 'Invariantes de negocio verificables RN-001..RN-044 y normativa peruana: IGV 18%, SUNAT, DNI/RUC, Ley 29733.'
---

# Reglas de negocio

Cada regla es un invariante verificable con un test. Los términos se definen en el [glosario](./glossary.md). Los valores marcados `[Supuesto: OQ-xxx]` se implementan y se revisan al validar con negocio.

## Generales

### RN-001

Todo dato de negocio pertenece a exactamente un tenant. Stock, cajas, bahías, OS y comprobantes pertenecen además a una sucursal de ese tenant.

### RN-002

Los montos se expresan en soles (PEN) con 2 decimales. Se calcula por línea y se redondea al céntimo (half-up) al totalizar.

### RN-003

IGV del 18%, configurable por tenant solo ante un cambio legal. Los precios al público incluyen IGV y el comprobante desglosa la base imponible y el IGV. Todos los ítems son gravados; inafectos y exonerados no se soportan en el MVP [Supuesto: OQ-012](../roadmap/open-questions.md#oq-012).

### RN-004

Toda operación registra quién la hizo (usuario u operario identificado por PIN), desde qué dispositivo y cuándo (hora del dispositivo y hora del servidor).

## Clientes y vehículos

### RN-005

La placa es única por tenant. Se guarda en mayúsculas, sin espacios ni guiones.

### RN-006

Todo vehículo tiene un tipo (auto, SUV, camioneta, moto); sin tipo no se puede crear una OS.

### RN-007

El km de una OS no puede ser menor al último km registrado del vehículo, salvo una corrección hecha por OWN o MGR con motivo.

### RN-008

El DNI tiene 8 dígitos. El RUC tiene 11 dígitos y dígito verificador (módulo 11) válido. Si se consulta en línea, el nombre o razón social se toma de la consulta.

## Catálogo

### RN-009

El precio de un servicio se resuelve por (servicio, tipo de vehículo, sucursal). Si no existe precio para esa combinación, el ítem no se puede agregar a la OS.

### RN-010

Al agregar un ítem, la OS congela su precio: un cambio posterior del catálogo no altera las OS abiertas. Cambiar precios requiere conexión ([RN-044](#rn-044)).

## Orden de servicio

### RN-011

Una OS solo cambia de estado por las transiciones definidas en [state-service-order.mmd](../architecture/diagrams/state-service-order.mmd).

### RN-012

El check-in exige km y tipo de vehículo. Todo daño previo marcado exige al menos una foto.

### RN-013

Para pasar a `En proceso` la OS necesita al menos un operario asignado y una bahía.

### RN-014

Un adicional no se ejecuta ni se cobra sin aprobación del cliente: desde el link de seguimiento o registrada por CSH, OWN o MGR con el medio (presencial o teléfono).

### RN-015

Para pasar a `Entregado` la OS debe estar pagada en su totalidad o cargada a un cliente con crédito aprobado ([RN-036](#rn-036)).

### RN-016

Una OS `Entregado` o `Cancelado` es inmutable salvo las notas. Las correcciones económicas se hacen con nota de crédito.

### RN-017

Cancelar una OS exige motivo y rol OWN o MGR. El consumo ya registrado queda como salida de stock con motivo "OS cancelada"; si se recupera, MGR lo devuelve con un ajuste [Supuesto: OQ-009](../roadmap/open-questions.md#oq-009).

## Seguimiento público

### RN-018

El token de seguimiento tiene al menos 128 bits aleatorios. La vista pública no muestra nombre, documento ni teléfono del cliente, y la placa aparece parcialmente oculta. Solo permite aprobar o rechazar adicionales. Expira 7 días después de la entrega [Supuesto: OQ-011](../roadmap/open-questions.md#oq-011).

## Ventas / POS

### RN-019

Un descuento mayor al umbral del tenant requiere aprobación de OWN o MGR. Umbral por defecto: 10% del total [Supuesto: OQ-018](../roadmap/open-questions.md#oq-018).

### RN-020

La suma de los pagos es igual al total del comprobante. Solo el efectivo puede exceder su parte, y el exceso se registra como vuelto.

### RN-021

Todo cobro se registra en la sesión de caja abierta del terminal que cobra.

## Facturación electrónica SUNAT

### RN-022

La factura exige cliente con RUC válido. Una boleta desde S/ 700 exige DNI del cliente; el monto es configurable por tenant [Supuesto: OQ-013](../roadmap/open-questions.md#oq-013).

### RN-023

Cada terminal tiene series propias por tipo de comprobante: `B###` para boleta y `F###` para factura. La nota de crédito usa una serie con la letra del comprobante que modifica. Ver [ADR-003](../architecture/adr/ADR-003-sunat-series-per-terminal.md).

### RN-024

Dentro de una serie el correlativo es estrictamente creciente, sin huecos ni repeticiones.

### RN-025

Un comprobante emitido no se modifica ni se elimina. Se anula o corrige solo con nota de crédito o comunicación de baja, y eso requiere conexión.

### RN-026

Todo comprobante se envía a la OSE/PSE dentro del plazo legal. El sistema alerta cuando un comprobante pendiente se acerca al límite. Plazo: 3 días calendario desde la emisión, con alerta 24 horas antes; las boletas se envían de forma individual. Ambos valores son configurables por tenant [Supuesto: OQ-013](../roadmap/open-questions.md#oq-013).

## Caja

### RN-027

Un terminal tiene como máximo una sesión de caja abierta. La apertura declara el fondo de caja.

### RN-028

El cierre exige arqueo por método de pago. La diferencia se registra junto con quién cerró. Cerrar requiere conexión.

### RN-029

Todo movimiento de caja exige tipo (ingreso o egreso), categoría, monto y responsable.

## Inventario

### RN-030

El stock de un producto en una sucursal es la suma de sus movimientos de kardex. No hay cambios de stock sin movimiento.

### RN-031

El costo unitario es promedio ponderado y se recalcula en cada entrada.

### RN-032

Un producto fraccionable tiene una unidad base (por ejemplo, litro) y presentaciones con factor de conversión (cilindro = 208 L). El stock se controla en la unidad base. Sin control de lotes ni vencimientos [Supuesto: OQ-003](../roadmap/open-questions.md#oq-003).

### RN-033

Una operación hecha sin conexión nunca se bloquea por falta de stock: el stock puede quedar negativo y, al sincronizar, se genera una alerta de conciliación para la sucursal. Con conexión se aplica el mismo comportamiento [Supuesto: OQ-010](../roadmap/open-questions.md#oq-010).

### RN-034

Ajustes y mermas exigen motivo y rol OWN o MGR.

### RN-035

Una transferencia descuenta stock en el origen al enviarse y lo suma en el destino al recibirse. Mientras tanto queda `En tránsito`.

## Finanzas

### RN-036

Solo se vende a crédito a clientes con línea de crédito habilitada; la venta genera una cuenta por cobrar. Cada línea tiene límite en soles y plazo en días (por defecto 30); la venta a crédito se acepta si la deuda resultante no supera el límite [Supuesto: OQ-005](../roadmap/open-questions.md#oq-005).

### RN-037

Todo egreso tiene categoría, sucursal, fecha y monto. El comprobante del proveedor es opcional.

## Personal

### RN-038

La comisión se genera cuando la OS pasa a `Entregado`, por servicio, con regla de porcentaje o monto fijo. La base del porcentaje es el precio de la línea sin IGV; con varios operarios se reparte en partes iguales; los productos no generan comisión [Supuesto: OQ-002](../roadmap/open-questions.md#oq-002).

### RN-039

Liquidación del periodo = comisiones + propinas − adelantos. No reemplaza la planilla legal.

### RN-040

Nadie otorga un rol superior al propio y todo tenant conserva siempre al menos un OWN activo.

### RN-041

Tras N intentos fallidos de PIN, el operario queda bloqueado temporalmente en ese dispositivo (N configurable).

### RN-042

El método de marcación (QR de la sucursal, geocerca o selfie) se configura por sucursal. La ubicación se toma solo en el momento de marcar: no hay rastreo continuo (Ley 29733).

### RN-043

Datos personales (Ley 29733 y su reglamento): cada dato se recoge con una finalidad informada; los avisos por WhatsApp y la selfie de marcación requieren consentimiento; se atienden los derechos ARCO y se guarda solo lo necesario.

## Operación offline

### RN-044

Requieren conexión: anular o emitir nota de crédito, cerrar caja, cambiar precios, gestionar usuarios y roles. El resto de operaciones de [M-01 a M-08](./domain-modules.md) funciona sin conexión ([offline-sync-design](../architecture/offline-sync-design.md)).
