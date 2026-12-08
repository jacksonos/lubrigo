---
id: biz-domain-modules
layer: business
status: draft
phase: cross-cutting
depends_on: [biz-glossary, biz-rules]
summary: 'Los 16 módulos de dominio (M-01..M-16): alcance, entradas, salidas, reglas aplicables y fase del roadmap.'
---

# Módulos de dominio

Fases: [phases.md](../roadmap/phases.md). Reglas: [business-rules.md](./business-rules.md).

| ID            | Módulo                        | Grupo            | Fase                              |
| ------------- | ----------------------------- | ---------------- | --------------------------------- |
| [M-01](#m-01) | Clientes y vehículos          | Núcleo operativo | F1                                |
| [M-02](#m-02) | Catálogo                      | Núcleo operativo | F1                                |
| [M-03](#m-03) | Orden de servicio             | Núcleo operativo | F1                                |
| [M-04](#m-04) | Tablero en tiempo real        | Núcleo operativo | F1                                |
| [M-05](#m-05) | Seguimiento público           | Núcleo operativo | F1                                |
| [M-06](#m-06) | Ventas / POS                  | Comercial        | F2                                |
| [M-07](#m-07) | Facturación electrónica SUNAT | Comercial        | F2                                |
| [M-08](#m-08) | Caja                          | Comercial        | F2                                |
| [M-09](#m-09) | Finanzas                      | Comercial        | F5                                |
| [M-10](#m-10) | Inventario                    | Inventario       | F3                                |
| [M-11](#m-11) | Compras y proveedores         | Inventario       | F3                                |
| [M-12](#m-12) | Colaboradores                 | Personal         | F0 (ficha y PIN), F4 (comisiones) |
| [M-13](#m-13) | Asistencia y monitoreo        | Personal         | F4                                |
| [M-14](#m-14) | Reportes y dashboard          | Transversal      | F5                                |
| [M-15](#m-15) | Plataforma SaaS               | Transversal      | F0 (base), F6 (comercial)         |
| [M-16](#m-16) | Crecimiento                   | Post-MVP         | F7                                |

## Núcleo operativo

### M-01

**Clientes y vehículos.**

- Alcance: alta y búsqueda por placa; cliente persona (DNI) o empresa (RUC), con consulta DNI/RUC; varios conductores por vehículo; historial; próximo mantenimiento por km o fecha.
- Entradas: placa, datos del cliente, km de cada OS.
- Salidas: ficha del vehículo con historial y sugerencias para M-03; destinatarios para M-16.
- Reglas: [RN-005](./business-rules.md#rn-005), [RN-006](./business-rules.md#rn-006), [RN-007](./business-rules.md#rn-007), [RN-008](./business-rules.md#rn-008).

### M-02

**Catálogo.**

- Alcance: servicios, productos (viscosidad y spec del aceite, compatibilidad de filtros), combos, precio por tipo de vehículo y sucursal, receta de consumo.
- Entradas: definiciones de OWN o MGR.
- Salidas: precios para M-03 y M-06; recetas para M-10.
- Reglas: [RN-009](./business-rules.md#rn-009), [RN-010](./business-rules.md#rn-010).

### M-03

**Orden de servicio (OS).**

- Alcance: check-in (km, combustible, fotos de daños, objetos de valor, firma, checklist); ítems; asignación de bahía y operarios; timer por etapa; adicionales; consumo real.
- Entradas: vehículo (M-01), precios (M-02), aprobaciones (M-05).
- Salidas: OS lista para cobro (M-06), consumo (M-10), base de comisión (M-12), eventos para M-04 y M-05.
- Estados: [state-service-order.mmd](../architecture/diagrams/state-service-order.mmd).
- Reglas: [RN-011](./business-rules.md#rn-011) a [RN-017](./business-rules.md#rn-017).

### M-04

**Tablero en tiempo real.**

- Alcance: kanban por estado y por bahía, tiempos de espera, alerta por OS demorada, modo TV.
- Entradas: eventos de M-03.
- Salidas: vista; no genera datos.
- Cola por orden de llegada; ETA y demora según [Supuesto: OQ-015](../roadmap/open-questions.md#oq-015); clientes esperan en el local [Supuesto: OQ-006](../roadmap/open-questions.md#oq-006).

### M-05

**Seguimiento público.**

- Alcance: link o QR con token; estado, ETA, fotos; aprobar o rechazar adicionales; aviso "listo" por WhatsApp (click-to-chat en el MVP).
- Entradas: OS (M-03).
- Salidas: aprobaciones hacia M-03.
- Reglas: [RN-014](./business-rules.md#rn-014), [RN-018](./business-rules.md#rn-018), [RN-043](./business-rules.md#rn-043).

## Comercial y dinero

### M-06

**Ventas / POS.**

- Alcance: cobro de OS y venta de mostrador; pagos mixtos (efectivo, Yape, Plin, tarjeta, transferencia); descuentos; venta a crédito.
- Entradas: OS lista (M-03), catálogo (M-02), sesión de caja (M-08).
- Salidas: venta para M-07, pagos para M-08, salida de stock para M-10, CxC para M-09.
- Reglas: [RN-019](./business-rules.md#rn-019) a [RN-021](./business-rules.md#rn-021), [RN-036](./business-rules.md#rn-036).

### M-07

**Facturación electrónica SUNAT.**

- Alcance: boleta, factura, nota de crédito, resumen diario y baja, todo vía OSE/PSE por API; series por terminal.
- Entradas: venta (M-06).
- Salidas: comprobante con CDR; PDF y XML.
- Estados: [state-sunat-document.mmd](../architecture/diagrams/state-sunat-document.mmd).
- Reglas: [RN-022](./business-rules.md#rn-022) a [RN-026](./business-rules.md#rn-026). Proveedor detrás de un adaptador, simulado en desarrollo [Supuesto: OQ-004](../roadmap/open-questions.md#oq-004).

### M-08

**Caja.**

- Alcance: apertura con fondo, movimientos, cierre con arqueo por método, diferencias.
- Entradas: pagos (M-06), movimientos manuales.
- Salidas: cierre de caja para M-09 y M-14.
- Estados: [state-cash-session.mmd](../architecture/diagrams/state-cash-session.mmd).
- Reglas: [RN-027](./business-rules.md#rn-027) a [RN-029](./business-rules.md#rn-029).

### M-09

**Finanzas.**

- Alcance: egresos categorizados y recurrentes, otros ingresos, CxC (flotas), CxP (proveedores), estado de resultados simple, flujo de caja.
- Entradas: cierres (M-08), CxC (M-06), CxP (M-11), liquidaciones (M-12).
- Salidas: estados para M-14.
- Reglas: [RN-036](./business-rules.md#rn-036), [RN-037](./business-rules.md#rn-037).

## Inventario y compras

### M-10

**Inventario.**

- Alcance: stock por sucursal, kardex valorizado, fraccionables, ajustes, mermas, transferencias, conteo físico, mínimos y alertas, conciliación de negativos.
- Entradas: consumo (M-03), ventas (M-06), recepciones (M-11).
- Salidas: alertas de mínimo y de negativos; costo para M-14.
- Reglas: [RN-030](./business-rules.md#rn-030) a [RN-035](./business-rules.md#rn-035).
- El consumo registrado desde F1 se convierte en kardex al activar F3 [Supuesto: OQ-017](../roadmap/open-questions.md#oq-017).

### M-11

**Compras y proveedores.**

- Alcance: proveedores, orden de compra, recepción, factura del proveedor, CxP.
- Entradas: necesidades (alertas de M-10).
- Salidas: entradas de stock (M-10), CxP (M-09).

## Personal

### M-12

**Colaboradores.**

- Alcance: ficha, rol, sucursal, turnos, PIN; comisiones, propinas, adelantos, liquidación semanal o quincenal. No es planilla legal.
- Entradas: OS entregadas (M-03).
- Salidas: liquidaciones (M-09), productividad (M-14).
- Reglas: [RN-038](./business-rules.md#rn-038) a [RN-041](./business-rules.md#rn-041).

### M-13

**Asistencia y monitoreo.**

- Alcance: marcación (QR, geocerca o selfie); panel en vivo (presencia, OS y bahía actual, tiempo en tarea, tiempo ocioso); productividad.
- Entradas: marcaciones, asignaciones de M-03.
- Salidas: horas y presencia para M-12 y M-14.
- Reglas: [RN-042](./business-rules.md#rn-042), [RN-043](./business-rules.md#rn-043). Métricas: [Supuesto: OQ-014](../roadmap/open-questions.md#oq-014).

## Transversales

### M-14

**Reportes y dashboard.**

- Alcance: ventas por día, servicio, operario y sucursal; ticket promedio; autos por día; margen por producto; tasa de retorno de clientes.
- Entradas: todos los módulos. Solo lectura y siempre con conexión.

### M-15

**Plataforma SaaS.**

- Alcance: tenants, sucursales, terminales, bahías, usuarios, roles, auditoría, configuración por tenant (series, impuestos, logo); en F6, planes, suscripción y onboarding autoservicio.
- Reglas: [RN-001](./business-rules.md#rn-001), [RN-004](./business-rules.md#rn-004), [RN-040](./business-rules.md#rn-040). Precio: suscripción mensual por sucursal [Supuesto: OQ-008](../roadmap/open-questions.md#oq-008).

### M-16

**Crecimiento (post-MVP).**

- Alcance: recordatorios automáticos de mantenimiento (WhatsApp API), fidelización por puntos o lavado gratis, membresías de lavado ilimitado, citas y reservas, portal de flotas, app de cliente.

## Diagramas relacionados

- [uml-domain-model.mmd](./diagrams/uml-domain-model.mmd)
- [uml-use-cases.mmd](./diagrams/uml-use-cases.mmd)
