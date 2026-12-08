---
id: roadmap-phases
layer: roadmap
status: draft
phase: cross-cutting
depends_on: [biz-domain-modules, biz-use-cases, adr-001, adr-002, adr-003, adr-004]
summary: 'Roadmap F0-F7: módulos, entregables, dependencias, preguntas que bloquean y criterios de aceptación verificables por fase.'
---

# Fases

Meta del piloto con 1 o 2 negocios reales: F0 a F2. Módulos: [domain-modules](../business/domain-modules.md). Supuestos: [open-questions](./open-questions.md).

| Fase      | Nombre              | Módulos                         | Depende de | Supuestos que usa                              |
| --------- | ------------------- | ------------------------------- | ---------- | ---------------------------------------------- |
| [F0](#f0) | Fundaciones         | M-15 (base), M-12 (ficha y PIN) | —          | —                                              |
| [F1](#f1) | Operación           | M-01 a M-05                     | F0         | OQ-001, OQ-006, OQ-009, OQ-011, OQ-015, OQ-016 |
| [F2](#f2) | Cobro (MVP piloto)  | M-06, M-07, M-08                | F1         | OQ-004, OQ-005, OQ-012, OQ-013, OQ-017, OQ-018 |
| [F3](#f3) | Inventario          | M-10, M-11                      | F2         | OQ-003, OQ-010                                 |
| [F4](#f4) | Personas            | M-12, M-13                      | F1         | OQ-002, OQ-014                                 |
| [F5](#f5) | Finanzas y reportes | M-09, M-14                      | F2, F3, F4 | OQ-005                                         |
| [F6](#f6) | SaaS comercial      | M-15 (comercial)                | F2         | OQ-008                                         |
| [F7](#f7) | Crecimiento         | M-16                            | F5         | —                                              |

### F0

**Fundaciones.**

- Entregables:
  - Monorepo y CI (lint, typecheck, tests).
  - `infra/docker-compose.yml` con Postgres, PowerSync, `redis-cache`, `redis-queue` y almacenamiento S3-compatible.
  - Esquema base con RLS; auth de usuarios y dispositivos; tenants, sucursales, terminales, bahías, roles y PIN de operario.
  - Shell PWA instalable.
  - Pipeline de comandos de punta a punta (`command_log`, outbox).
  - Capa de caché con namespaces, rate limiting y BullMQ.
- Decisiones a cerrar: [ADR-001](../architecture/adr/ADR-001-local-first-powersync.md) (spike), acceso a datos y hosting ([tech-stack](../architecture/tech-stack.md#decisiones-técnicas-pendientes-f0)).
- Criterios de aceptación:
  - AC-F0-01: una OS de prueba creada sin red en la tablet A aparece en B y en Postgres al reconectar, sin duplicados (E2E con Playwright).
  - AC-F0-02: reenviar un lote de comandos produce el mismo estado ([ADR-002](../architecture/adr/ADR-002-command-event-writes.md)).
  - AC-F0-03: el test de cobertura de RLS falla si una tabla con `tenant_id` no tiene RLS forzado.
  - AC-F0-04: un dispositivo del tenant A no recibe filas del tenant B por sync.
  - AC-F0-05: con `redis-cache` detenido la API responde; con `redis-queue` detenido el outbox acumula y luego despacha sin duplicados.
  - AC-F0-06: un operario se identifica por PIN offline y queda bloqueado tras N intentos fallidos ([RN-041](../business/business-rules.md#rn-041)).

### F1

**Operación: el taller deja el cuaderno.**

- Entregables: clientes y vehículos con consulta DNI/RUC, catálogo con precio por tipo, OS completa (check-in con fotos y firma, estados, bahías, adicionales, consumo registrado), tablero en tiempo real, modo TV, seguimiento público con SSE, click-to-chat de WhatsApp.
- Casos de uso: [UC-01](../business/use-cases.md#uc-01), [UC-02](../business/use-cases.md#uc-02), [UC-03](../business/use-cases.md#uc-03), [UC-09](../business/use-cases.md#uc-09).
- Criterios de aceptación:
  - AC-F1-01: todas las transiciones de [state-service-order.mmd](../architecture/diagrams/state-service-order.mmd) tienen test; las no definidas se rechazan.
  - AC-F1-02: un cambio de estado en una tablet llega a otra de la misma sucursal en menos de 2 s con conexión.
  - AC-F1-03: el cliente aprueba un adicional por el link y la aprobación aparece en el tablero.
  - AC-F1-04: la vista pública no expone datos personales y responde igual ante un token vencido y uno inválido.
  - AC-F1-05: placa duplicada creada en dos tablets offline: el servidor la resuelve según [offline-sync-design](../architecture/offline-sync-design.md#resolución-de-conflictos).

### F2

**Cobro: MVP piloto, se puede operar un día completo.**

- Entregables: POS con pagos mixtos, venta de mostrador, caja (apertura, movimientos, arqueo, cierre), series por terminal, envío a OSE/PSE con outbox y BullMQ, notas de crédito, monitor de plazos.
- Casos de uso: [UC-04](../business/use-cases.md#uc-04) a [UC-08](../business/use-cases.md#uc-08).
- Criterios de aceptación:
  - AC-F2-01: cobro con boleta sin conexión; al reconectar se envía y vuelve aceptado (proveedor simulado; con el PSE real cuando haya credenciales, [Supuesto: OQ-004](./open-questions.md#oq-004)).
  - AC-F2-02: dos terminales cobran offline a la vez sin choque de correlativos ([ADR-003](../architecture/adr/ADR-003-sunat-series-per-terminal.md)).
  - AC-F2-03: un hueco de correlativo se rechaza y alerta a OWN.
  - AC-F2-04: no se puede cerrar caja sin conexión o con cobros pendientes de subir; el arqueo registra la diferencia.
  - AC-F2-05: un error transitorio de la OSE se reintenta con backoff hasta aceptarse.
  - AC-F2-06: piloto de un día completo en un negocio real sin volver al cuaderno.

### F3

**Inventario.**

- Entregables: kardex, fraccionables, costo promedio, consumo automático desde la OS y la venta, compras y recepciones, transferencias, conteo físico, alertas de mínimo y de negativos.
- Casos de uso: [UC-10](../business/use-cases.md#uc-10), [UC-11](../business/use-cases.md#uc-11).
- Criterios de aceptación:
  - AC-F3-01: el stock es igual a la suma de movimientos para todo producto y sucursal (test de propiedad).
  - AC-F3-02: vender 1 L de un cilindro de 208 L descuenta 1 L de la unidad base.
  - AC-F3-03: una venta offline que deja stock negativo genera una alerta de conciliación al sincronizar.
  - AC-F3-04: el costo promedio se recalcula correctamente en cada recepción.

### F4

**Personas.**

- Entregables: marcación (QR, geocerca, selfie), panel en vivo, comisiones, propinas, adelantos, liquidación, productividad.
- Casos de uso: [UC-12](../business/use-cases.md#uc-12), [UC-13](../business/use-cases.md#uc-13).
- Criterios de aceptación:
  - AC-F4-01: la comisión se genera solo al pasar la OS a `Entregado`.
  - AC-F4-02: la ubicación se guarda solo en el evento de marcación ([RN-042](../business/business-rules.md#rn-042)).
  - AC-F4-03: liquidación = comisiones + propinas − adelantos del periodo.

### F5

**Finanzas y reportes.**

- Entregables: egresos, otros ingresos, CxC y CxP, estado de resultados simple, flujo de caja, dashboards por sucursal y consolidado.
- Casos de uso: [UC-14](../business/use-cases.md#uc-14).
- Criterios de aceptación:
  - AC-F5-01: los totales de ventas del dashboard cuadran con la suma de comprobantes aceptados del periodo.
  - AC-F5-02: el estado de resultados refleja egresos, liquidaciones y costo de ventas (kardex).

### F6

**SaaS comercial.**

- Entregables: planes, cobro de suscripción, onboarding autoservicio, panel de plataforma.
- Criterios de aceptación:
  - AC-F6-01: un negocio nuevo se registra y emite su primera boleta de prueba sin intervención del equipo.

### F7

**Crecimiento.**

- Entregables: recordatorios automáticos por WhatsApp Cloud API, fidelización, membresías de lavado ilimitado, citas, portal de flotas.
- Criterios de aceptación: se definen al planificar la fase.

## Riesgo de secuencia

En F1–F2 la OS registra el consumo, pero el stock recién se mueve en F3; al activarse, el consumo se convierte en kardex con un backfill ([Supuesto: OQ-017](./open-questions.md#oq-017)).
