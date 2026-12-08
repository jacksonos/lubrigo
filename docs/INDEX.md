---
id: index
layer: roadmap
status: draft
phase: cross-cutting
depends_on: []
summary: 'Mapa maestro de la documentación de LubriFlow: qué archivo leer según la tarea, para cargar solo el contexto necesario.'
---

# INDEX: router de contexto

Proyecto: SaaS PWA local-first para lubricentros y lavados en Perú.

Cómo usarlo: busca tu tarea en "Rutas por tarea" y lee **solo** esos archivos. Si un archivo cita una RN, UC, ADR u OQ, sigue el link en vez de cargar el documento entero.

## Convenciones

- IDs: `RN-xxx` regla de negocio · `UC-xx` caso de uso · `M-xx` módulo · `ADR-xxx` decisión técnica · `OQ-xxx` pregunta abierta · `AC-Fx-xx` criterio de aceptación.
- `[Supuesto: OQ-xxx]` marca un valor decidido sin validar con negocio: se implementa y se revisa en pruebas.
- Cada concepto se define en un solo archivo; los demás enlazan.
- Diagramas `.mmd`: Mermaid puro, se abren con cualquier visor de Mermaid.

## Rutas por tarea

| Tarea                                   | Leer                                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Entender el producto por primera vez    | `business/domain-modules.md` → `roadmap/phases.md`                                                                               |
| Diseñar o implementar un módulo         | Su sección en `domain-modules.md` → las RN que enlaza → sus UC → `erd-core` o `erd-inventory-people`                             |
| Escribir un comando o una escritura     | `architecture/offline-sync-design.md` → `adr/ADR-002`                                                                            |
| Tocar OS o sus estados                  | `state-service-order.mmd` → RN-011 a RN-017                                                                                      |
| Tocar POS, caja o SUNAT                 | `flow-pos-cash-register.mmd` → `adr/ADR-003` → `seq-pos-sunat-queue.mmd` → `state-sunat-document.mmd` → `state-cash-session.mmd` |
| Tocar inventario                        | `flow-inventory-kardex.mmd` → RN-030 a RN-035 → `erd-inventory-people.mmd`                                                       |
| Caché, colas, locks, rate limit         | `architecture/redis-strategy.md` → `adr/ADR-004`                                                                                 |
| Auth, roles, tenants, PIN, link público | `architecture/multitenancy-security.md` → `business/actors-and-permissions.md`                                                   |
| Elegir una librería o servicio          | `architecture/tech-stack.md`                                                                                                     |
| Planificar una fase                     | `roadmap/phases.md` → las OQ que la bloquean                                                                                     |
| Duda de vocabulario                     | `business/glossary.md`                                                                                                           |

## Negocio (`business/`)

| Archivo                                                                                   | Propósito                                                  | Leer cuando                                                                     |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [glossary.md](./business/glossary.md)                                                     | Lenguaje ubicuo: taller, SUNAT, caja, inventario, personal | Un término no es claro o vas a nombrar entidades o campos                       |
| [actors-and-permissions.md](./business/actors-and-permissions.md)                         | Actores, dispositivos y matriz RBAC                        | Implementas autorización, pantallas por rol o el modo de dispositivo compartido |
| [domain-modules.md](./business/domain-modules.md)                                         | M-01..M-16: alcance, entradas, salidas, fase               | Empiezas cualquier módulo o necesitas saber qué entra en una fase               |
| [business-rules.md](./business/business-rules.md)                                         | Invariantes RN-001..RN-044 y normativa peruana             | Implementas validaciones o tests de dominio (lee solo las RN enlazadas)         |
| [use-cases.md](./business/use-cases.md)                                                   | UC-01..UC-14 con flujo y alternos                          | Diseñas una pantalla, un flujo o un test E2E                                    |
| [diagrams/bpmn-as-is-service-order.mmd](./business/diagrams/bpmn-as-is-service-order.mmd) | Proceso actual con cuaderno, Excel y WhatsApp              | Necesitas el dolor actual para priorizar o hacer UX                             |
| [diagrams/bpmn-to-be-service-order.mmd](./business/diagrams/bpmn-to-be-service-order.mmd) | Proceso objetivo de recepción a entrega                    | Implementas el flujo de punta a punta de una OS                                 |
| [diagrams/flow-pos-cash-register.mmd](./business/diagrams/flow-pos-cash-register.mmd)     | Apertura, cobro mixto, SUNAT, arqueo                       | Trabajas en POS o caja                                                          |
| [diagrams/flow-inventory-kardex.mmd](./business/diagrams/flow-inventory-kardex.mmd)       | Receta, granel, kardex, conciliación                       | Trabajas en inventario                                                          |
| [diagrams/uml-use-cases.mmd](./business/diagrams/uml-use-cases.mmd)                       | UC por actor, MVP vs post-MVP                              | Necesitas una vista rápida de alcance por actor                                 |
| [diagrams/uml-domain-model.mmd](./business/diagrams/uml-domain-model.mmd)                 | Entidades conceptuales y relaciones                        | Modelas el dominio antes de bajar al ERD                                        |

## Arquitectura (`architecture/`)

| Archivo                                                                                               | Propósito                                                             | Leer cuando                                                                    |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [tech-stack.md](./architecture/tech-stack.md)                                                         | Capas, responsabilidades, límites, monorepo, decisiones pendientes    | Agregas una dependencia o dudas en qué capa va algo                            |
| [offline-sync-design.md](./architecture/offline-sync-design.md)                                       | Local-first, comandos, conflictos, límites offline                    | Escribes cualquier funcionalidad que modifique datos                           |
| [redis-strategy.md](./architecture/redis-strategy.md)                                                 | Instancias, namespaces, TTL, locks, pub/sub, BullMQ, outbox           | Usas caché, colas, locks o rate limiting                                       |
| [multitenancy-security.md](./architecture/multitenancy-security.md)                                   | RLS, aislamiento en sync, auth, PIN, tokens, Ley 29733                | Tocas tablas nuevas, auth, Sync Streams o datos personales                     |
| [adr/ADR-001-local-first-powersync.md](./architecture/adr/ADR-001-local-first-powersync.md)           | Motor local-first PowerSync (go condicionado a S7)                    | Cierras S7 o cuestionas el motor de sync                                       |
| [adr/ADR-002-command-event-writes.md](./architecture/adr/ADR-002-command-event-writes.md)             | Escrituras como comandos idempotentes                                 | Defines un comando nuevo                                                       |
| [adr/ADR-003-sunat-series-per-terminal.md](./architecture/adr/ADR-003-sunat-series-per-terminal.md)   | Series por terminal y envío encolado                                  | Trabajas en facturación electrónica                                            |
| [adr/ADR-004-redis-ephemeral-and-queues.md](./architecture/adr/ADR-004-redis-ephemeral-and-queues.md) | Redis efímero en dos instancias y outbox                              | Cuestionas el uso de Redis o agregas una cola                                  |
| [spikes/spike-powersync.md](./architecture/spikes/spike-powersync.md)                                 | Resultados del spike de sync (S1–S7) y hallazgos H1–H10               | Trabajas en sync, el conector de subida o el service worker; o vas a cerrar S7 |
| [diagrams/c4-context.mmd](./architecture/diagrams/c4-context.mmd)                                     | C4 N1: sistema, actores, externos                                     | Necesitas el panorama de integraciones                                         |
| [diagrams/c4-container.mmd](./architecture/diagrams/c4-container.mmd)                                 | C4 N2: PWA, SQLite, PowerSync, API, Postgres, Redis, S3               | Configuras infraestructura o despliegue                                        |
| [diagrams/c4-component-api.mmd](./architecture/diagrams/c4-component-api.mmd)                         | C4 N3: módulos de la API y workers                                    | Creas un módulo de la API o un worker                                          |
| [diagrams/erd-core.mmd](./architecture/diagrams/erd-core.mmd)                                         | ERD F0–F2: tenancy, clientes, catálogo, OS, ventas, caja, SUNAT, sync | Escribes migraciones de F0–F2                                                  |
| [diagrams/erd-inventory-people.mmd](./architecture/diagrams/erd-inventory-people.mmd)                 | ERD F3–F5: inventario, compras, personal, finanzas                    | Escribes migraciones de F3–F5                                                  |
| [diagrams/state-service-order.mmd](./architecture/diagrams/state-service-order.mmd)                   | Estados de la OS con guards                                           | Implementas transiciones de la OS                                              |
| [diagrams/state-sunat-document.mmd](./architecture/diagrams/state-sunat-document.mmd)                 | Estados del comprobante                                               | Implementas el envío o la anulación de comprobantes                            |
| [diagrams/state-cash-session.mmd](./architecture/diagrams/state-cash-session.mmd)                     | Estados de la caja                                                    | Implementas apertura o cierre de caja                                          |
| [diagrams/seq-offline-sync.mmd](./architecture/diagrams/seq-offline-sync.mmd)                         | Offline → reconexión → validación → propagación                       | Implementas o depuras el pipeline de comandos                                  |
| [diagrams/seq-checkin-to-tracking.mmd](./architecture/diagrams/seq-checkin-to-tracking.mmd)           | Check-in, fotos, link público, SSE, aprobaciones                      | Implementas el check-in o el seguimiento público                               |
| [diagrams/seq-pos-sunat-queue.mmd](./architecture/diagrams/seq-pos-sunat-queue.mmd)                   | Cobro, correlativo, outbox, OSE con reintentos                        | Implementas cobro o workers SUNAT                                              |

## Roadmap (`roadmap/`)

| Archivo                                          | Propósito                                                                          | Leer cuando                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [phases.md](./roadmap/phases.md)                 | F0–F7 con entregables, dependencias y AC                                           | Planificas o cierras una fase                          |
| [f0-plan.md](./roadmap/f0-plan.md)               | Etapas de F0: spike con go/no-go, monorepo, infra, RLS, auth, comandos, Redis, PWA | Ejecutas o retomas trabajo de F0                       |
| [open-questions.md](./roadmap/open-questions.md) | OQ-001..OQ-018 y lo que bloquean                                                   | Encuentras un `[Supuesto]` o vas a validar con negocio |

## Fundacional

| Archivo                  | Propósito                                            | Leer cuando                                                                                                                 |
| ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [vision.md](./vision.md) | Brainstorm original del que salió esta documentación | Solo para rastrear el origen de una decisión. **No es fuente de verdad**: ante una diferencia mandan los archivos modulares |
