---
id: arch-redis
layer: architecture
status: draft
phase: cross-cutting
depends_on: [adr-004, arch-multitenancy-security]
summary: 'Redis: dos instancias, namespaces por tenant, TTL e invalidación, locks, pub/sub, BullMQ con outbox y fallback si Redis cae.'
---

# Estrategia Redis

Decisión: [ADR-004](./adr/ADR-004-redis-ephemeral-and-queues.md). La caché del dispositivo es SQLite ([offline-sync-design](./offline-sync-design.md)); Redis solo acelera el servidor.

## Instancias

| Instancia     | Uso                                  | `maxmemory-policy`             | Persistencia             |
| ------------- | ------------------------------------ | ------------------------------ | ------------------------ |
| `redis-cache` | Caché, rate limiting, locks, pub/sub | `allkeys-lru`                  | Ninguna (es descartable) |
| `redis-queue` | BullMQ                               | `noeviction` (lo exige BullMQ) | AOF `everysec`           |

Van separadas porque las políticas de memoria son incompatibles: una caché debe poder desalojar claves y una cola nunca.

## Namespaces

Formato: `{env}:v{n}:t:{tenantId}[:b:{branchId}]:{recurso}[:{id}]`

- `v{n}` es la versión del esquema de caché: subirla en un deploy invalida todo sin `FLUSH`.
- Toda clave de un tenant lleva `t:{tenantId}`. Hay un test que verifica que la capa de caché no puede leer claves de otro tenant.
- Nunca hay datos personales en el nombre de la clave: los tokens van como hash y no se usan placas, DNI ni teléfonos.
- Claves globales (sin tenant), solo para datos públicos externos: `{env}:v{n}:ext:{proveedor}:{hash}`.

## Caché

| Recurso                           | Clave (sufijo)             | TTL                                                                       | Invalidación                                                                                 |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Configuración del tenant          | `t:{t}:config`             | 10 min                                                                    | Al aplicar un comando de configuración                                                       |
| Catálogo y precios de la sucursal | `t:{t}:b:{b}:catalog`      | 10 min                                                                    | Al cambiar precio o catálogo (cambio online, [RN-044](../business/business-rules.md#rn-044)) |
| Permisos por usuario y sucursal   | `t:{t}:perm:{userId}`      | 10 min                                                                    | Al cambiar roles; también por revocación de sesión                                           |
| Consulta DNI/RUC                  | `ext:docid:{hash}`         | 7 días                                                                    | Solo TTL                                                                                     |
| Token de OSE/PSE                  | `t:{t}:ose:token`          | El del proveedor menos un margen                                          | Al recibir 401                                                                               |
| Snapshot de seguimiento público   | `t:{t}:track:{tokenHash}`  | Hasta la entrega + N días ([OQ-011](../roadmap/open-questions.md#oq-011)) | Se reescribe en cada cambio de la OS                                                         |
| Agregados del día                 | `t:{t}:b:{b}:dash:{fecha}` | 1–5 min                                                                   | TTL o recálculo por evento                                                                   |

Patrón: cache-aside. Si Redis falla, se lee de Postgres; nunca se falla una lectura por la caché.

## Rate limiting

| Objetivo                    | Clave                     | Ventana                                                                       |
| --------------------------- | ------------------------- | ----------------------------------------------------------------------------- |
| Login por email e IP        | `rl:login:{hash}`         | Ventana deslizante                                                            |
| PIN online por dispositivo  | `t:{t}:rl:pin:{deviceId}` | Ventana deslizante + bloqueo ([RN-041](../business/business-rules.md#rn-041)) |
| Seguimiento público por IP  | `rl:track:{ipHash}`       | Ventana deslizante                                                            |
| Consulta DNI/RUC por tenant | `t:{t}:rl:docid`          | Cuota diaria                                                                  |

Si Redis no está disponible: el login y el PIN usan un contador de respaldo en Postgres; el seguimiento público aplica un límite por instancia en memoria.

## Locks

`SET key token NX PX ttl`, liberado con un script que compara el token.

| Lock                                           | Clave                         | Para qué                                                                                             |
| ---------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| Asignar series a terminales                    | `t:{t}:lock:series`           | Que dos terminales no reciban la misma serie ([ADR-003](./adr/ADR-003-sunat-series-per-terminal.md)) |
| Comprobantes emitidos online desde el servidor | `t:{t}:lock:doc:{serie}`      | Notas de crédito y bajas emitidas online                                                             |
| Cierre de caja                                 | `t:{t}:lock:cash:{sessionId}` | Evitar dos cierres simultáneos                                                                       |
| Lote de comandos por dispositivo               | `t:{t}:lock:dev:{deviceId}`   | Procesar el lote de cada dispositivo en serie                                                        |

Los locks son una optimización. La garantía real está en Postgres: PK de `command_log`, unicidad de (serie, correlativo) y `SELECT … FOR UPDATE` donde corresponda.

Corrección a `vision.md`: los correlativos de comprobantes offline no usan un lock de Redis; los asigna el terminal dueño de la serie.

## Pub/Sub

| Canal                | Publica                               | Consume                                     |
| -------------------- | ------------------------------------- | ------------------------------------------- |
| `t:{t}:os:{orderId}` | API al aplicar un comando sobre la OS | SSE del seguimiento público de esa OS       |
| `t:{t}:b:{b}:board`  | API                                   | SSE del modo TV si no corre la PWA con sync |

El tiempo real interno del personal va por PowerSync, no por pub/sub. Si Redis cae, el SSE pasa a polling cada 15 s.

## Colas BullMQ (en `redis-queue`)

| Cola                     | Tipo                                                                      | Reintentos                                         |
| ------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------- |
| `sunat-send`             | Por comprobante; `jobId` = ID del comprobante                             | Backoff exponencial; tras agotarlos, alerta al MGR |
| `sunat-summary`          | Resumen diario, si aplica ([OQ-013](../roadmap/open-questions.md#oq-013)) | Ídem                                               |
| `sunat-deadline-monitor` | Repetible (cron)                                                          | —                                                  |
| `notifications`          | Avisos (WhatsApp API desde F7)                                            | Backoff                                            |
| `stock-reconcile`        | Por evento de stock negativo                                              | —                                                  |
| `reports-aggregate`      | Repetible                                                                 | —                                                  |
| `files-cleanup`          | Repetible                                                                 | —                                                  |

**Outbox**: la API inserta en `outbox` dentro de la misma transacción del comando. Un dispatcher lo publica en BullMQ y lo marca como despachado. Si `redis-queue` cae, el outbox acumula y se despacha al volver. Ningún job de facturación existe solo en Redis.

## Seguridad y operación

- ACL con un usuario por servicio (api, worker), TLS en producción, sin puertos públicos.
- Métricas: hit ratio, memoria, latencia, tamaño de las colas, jobs fallidos y antigüedad del outbox.
- En local, `infra/docker-compose.yml` levanta las dos instancias. En producción: Redis gestionado o contenedores propios con persistencia para `redis-queue`.

## Pruebas exigidas

- Con `redis-cache` detenido, la API responde leyendo de Postgres.
- Con `redis-queue` detenido, el outbox acumula; al volver Redis, los jobs se despachan sin duplicados.
- Una clave de un tenant no se puede leer desde otro.

## Diagramas relacionados

- [seq-checkin-to-tracking.mmd](./diagrams/seq-checkin-to-tracking.mmd)
- [seq-pos-sunat-queue.mmd](./diagrams/seq-pos-sunat-queue.mmd)
- [c4-container.mmd](./diagrams/c4-container.mmd)
