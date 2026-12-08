---
id: biz-glossary
layer: business
status: draft
phase: cross-cutting
depends_on: []
summary: 'Lenguaje ubicuo de LubriFlow: términos del taller, de SUNAT, de caja, de inventario y de personal, con su significado exacto.'
---

# Glosario

Términos de negocio. Los términos técnicos (comando, sync, outbox) se definen en [offline-sync-design](../architecture/offline-sync-design.md).

## Operación del taller

| Término                | Definición                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| Tenant                 | Negocio cliente del SaaS (una empresa con RUC). Agrupa sucursales, usuarios y datos.                        |
| Sucursal               | Local físico de un tenant. Tiene stock, cajas, bahías y personal propios.                                   |
| OS (orden de servicio) | Registro de la atención de un vehículo, de la recepción a la entrega. Ver [M-03](./domain-modules.md#m-03). |
| Bahía                  | Puesto físico de trabajo (rampa, foso, box de lavado) donde se atiende una OS.                              |
| Check-in               | Recepción del vehículo: km, nivel de combustible, daños previos, objetos de valor, firma.                   |
| Checklist multipunto   | Lista de inspección estándar que se completa en la OS.                                                      |
| Adicional              | Ítem detectado durante la atención y no pedido al ingreso; requiere aprobación del cliente.                 |
| Control de calidad     | Revisión antes de marcar la OS como Lista.                                                                  |
| Tipo de vehículo       | Categoría (auto, SUV, camioneta, moto) que determina el precio del servicio.                                |
| Placa                  | Matrícula peruana; clave de búsqueda del vehículo. Se guarda normalizada (mayúsculas, sin guion).           |
| Servicio               | Trabajo vendible (cambio de aceite, lavado full, encerado).                                                 |
| Producto               | Bien vendible o consumible (aceite, filtro, shampoo).                                                       |
| Combo                  | Paquete de servicios y productos con un precio propio.                                                      |
| Receta de consumo      | Cantidad estándar de productos que consume un servicio.                                                     |
| Consumo real           | Cantidad de productos efectivamente usada en una OS; puede diferir de la receta.                            |
| Token de seguimiento   | Código no adivinable del link o QR público de una OS.                                                       |
| Modo TV                | Vista del tablero para la sala de espera, con placas parcialmente ocultas.                                  |
| Próximo mantenimiento  | Fecha o km sugeridos para el siguiente servicio del vehículo.                                               |

## Comercial y facturación (Perú)

| Término              | Definición                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------ |
| S/ (PEN)             | Moneda de operación: sol peruano.                                                          |
| IGV                  | Impuesto General a las Ventas, 18%.                                                        |
| DNI                  | Documento de identidad de persona natural (8 dígitos).                                     |
| RUC                  | Registro Único de Contribuyentes (11 dígitos). Obligatorio para emitir factura al cliente. |
| SUNAT                | Administración tributaria del Perú.                                                        |
| Comprobante          | Documento tributario electrónico: boleta, factura o nota de crédito.                       |
| Boleta               | Comprobante para consumidor final (DNI o anónimo).                                         |
| Factura              | Comprobante para empresas o personas con RUC; permite crédito fiscal.                      |
| Nota de crédito      | Comprobante que anula o corrige, total o parcialmente, uno ya emitido.                     |
| Resumen diario       | Envío agrupado de boletas a SUNAT, según lo permita la normativa vigente.                  |
| Comunicación de baja | Solicitud de anulación de una factura ante SUNAT.                                          |
| OSE                  | Operador de Servicios Electrónicos: valida comprobantes por encargo de SUNAT.              |
| PSE                  | Proveedor de Servicios Electrónicos: emite comprobantes por cuenta del contribuyente.      |
| CDR                  | Constancia de recepción que devuelve SUNAT u OSE (aceptado, rechazado u observado).        |
| Terminal             | Punto de emisión (caja o dispositivo) con series propias.                                  |
| Serie                | Prefijo de 4 caracteres del comprobante: `B###` para boleta, `F###` para factura.          |
| Correlativo          | Número secuencial dentro de una serie.                                                     |
| Pago mixto           | Cobro de un comprobante con más de un método de pago.                                      |
| Yape / Plin          | Billeteras digitales peruanas; se registran con su número de operación.                    |
| CxC / CxP            | Cuentas por cobrar (clientes a crédito) / cuentas por pagar (proveedores).                 |

## Caja

| Término            | Definición                                                                           |
| ------------------ | ------------------------------------------------------------------------------------ |
| Sesión de caja     | Periodo entre la apertura y el cierre de una caja en un terminal.                    |
| Fondo de caja      | Efectivo inicial declarado en la apertura.                                           |
| Movimiento de caja | Ingreso o egreso de efectivo que no es una venta (por ejemplo, pago a un proveedor). |
| Arqueo             | Conteo del dinero real por método de pago al cierre, comparado con lo esperado.      |
| Diferencia de caja | Arqueo menos esperado; sobrante si es positivo, faltante si es negativo.             |

## Inventario

| Término                  | Definición                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| Kardex                   | Registro cronológico de los movimientos de stock de un producto por sucursal, con su costo.    |
| Costo promedio ponderado | Costo unitario recalculado en cada entrada según cantidades y costos.                          |
| Unidad base              | Unidad mínima de control de stock (por ejemplo, litro).                                        |
| Presentación             | Forma de venta o compra con un factor hacia la unidad base (cilindro de 208 L, galón, cuarto). |
| Fraccionable             | Producto que se vende en fracciones de su presentación de compra (aceite a granel).            |
| Merma                    | Pérdida de stock no vendida (derrame, vencimiento, daño).                                      |
| Ajuste                   | Corrección manual de stock con motivo.                                                         |
| Conteo físico            | Inventario real contado y comparado con el stock del sistema.                                  |
| Transferencia            | Traslado de stock entre sucursales del mismo tenant.                                           |
| Conciliación de stock    | Revisión de stocks negativos generados durante la operación offline.                           |

## Personal

| Término                | Definición                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Colaborador            | Persona que trabaja en una sucursal (operario, cajero, encargado).                                                              |
| Operario               | Técnico o lavador que ejecuta las OS.                                                                                           |
| PIN de operario        | Código corto para identificarse en una tablet compartida.                                                                       |
| Dispositivo compartido | Tablet de la sucursal que usan varios operarios, cada uno identificado con su PIN.                                              |
| Marcación              | Registro de entrada o salida del colaborador.                                                                                   |
| Geocerca               | Radio alrededor de la sucursal dentro del cual una marcación es válida.                                                         |
| Comisión               | Monto que gana el operario por un servicio ejecutado.                                                                           |
| Adelanto               | Pago anticipado al colaborador que se descuenta en la liquidación.                                                              |
| Liquidación            | Cálculo periódico: comisiones + propinas − adelantos. No es la planilla legal.                                                  |
| Tiempo ocioso          | Tiempo con marcación de entrada y sin ninguna OS `En proceso` asignada [Supuesto: OQ-014](../roadmap/open-questions.md#oq-014). |
