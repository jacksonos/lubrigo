---
id: arch-offline-sync
layer: architecture
status: draft
phase: F0
depends_on: [adr-001, adr-002, adr-003, biz-rules]
summary: 'Diseño local-first: lectura por PowerSync, escritura por comandos idempotentes UUIDv7, resolución de conflictos y límites offline.'
---

# Diseño offline y sincronización

Decisiones base: [ADR-001](./adr/ADR-001-local-first-powersync.md) (motor) y [ADR-002](./adr/ADR-002-command-event-writes.md) (comandos).

## Términos

| Término              | Definición                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------- |
| Local-first          | La UI lee y escribe en la BD local; la red solo sincroniza.                                   |
| Comando              | Intención de negocio inmutable (`AddOrderItem`, `RegisterPayment`) con ID propio.             |
| Proyección optimista | Efecto local esperado de un comando, mostrado antes de que el servidor lo confirme.           |
| Checkpoint           | Punto en que el dispositivo recibe el estado del servidor y descarta su proyección optimista. |
| Comando rechazado    | Comando que el servidor no aplicó por violar una regla; queda visible para revisión.          |

## Camino de lectura

1. Postgres es la fuente de verdad. PowerSync replica los cambios por **Sync Streams** (`edition: 3`; las _sync rules_ están obsoletas), filtrados con claims del JWT (`auth.parameter('tenant_id')`, `IN auth.parameter('branch_ids')`).
2. Streams:
   - Del tenant: catálogo, clientes, vehículos, colaboradores, configuración.
   - De la sucursal: OS abiertas y de los últimos 30 días ([Supuesto: OQ-007](../roadmap/open-questions.md#oq-007)), sesiones de caja, series del terminal, stock de la sucursal.
   - Del dispositivo: sus filas de `command_log` (resultado de cada comando).
3. El dispositivo recibe solo los datos de las sucursales de su sesión.
4. Las consultas locales son reactivas: tablero y modo TV se actualizan sin polling.
5. Fuera de los streams (solo online): reportes ([M-14](../business/domain-modules.md#m-14)), historial antiguo, seguimiento público.

## Camino de escritura

1. La acción del usuario genera un comando (esquema en `packages/domain`):
   `{ id: UUIDv7, type, version, payload, tenantId, branchId, deviceId, actorId, clientTs, deviceSeq }`.
2. En **una** transacción local: se inserta el comando en `command_log` con `result = 'pending'` y se aplica su proyección optimista sobre las tablas locales.
3. El conector de subida recorre la cola CRUD en orden y envía a la API solo las filas nuevas de `command_log`, agrupadas en lotes (`getCrudBatch`). El CRUD de la proyección se descarta.
4. La API, por cada comando:
   - Si su ID ya existe en `command_log`, devuelve el resultado previo (idempotencia).
   - Valida el esquema, el tenant (RLS) y las reglas de negocio contra el estado actual, con el mismo `packages/domain` del cliente.
   - Aplica los cambios y escribe la fila de `command_log` con `applied` en la misma transacción.
   - Si una regla falla, escribe `rejected` con un código de motivo y **responde 200**: un rechazo es un resultado, no un error.
5. PowerSync replica el resultado. En el checkpoint, el dispositivo reemplaza su proyección por el estado del servidor: un comando rechazado se revierte solo.
6. El stream del dispositivo devuelve su `command_log`; la app muestra los rechazados al MGR ([UC-09](../business/use-cases.md#uc-09)). No hace falta una tabla local aparte.

### Reglas del conector (del [spike](./spikes/spike-powersync.md#hallazgos))

- Mientras la cola de subida no está vacía, PowerSync **no aplica ningún checkpoint**. Un comando que la API no logra procesar deja al dispositivo sin recibir cambios. Por eso: la API responde 5xx solo ante fallas técnicas transitorias; un payload inválido se rechaza con `INVALID_COMMAND`; se alerta cuando la cola de un dispositivo supera 15 minutos sin vaciarse.
- Toda petición del conector lleva tiempo máximo (`AbortSignal.timeout`, 15 s): una conexión medio caída no puede detener la cola.
- La cola cuenta operaciones CRUD (comando + proyección). La UI muestra comandos pendientes contando `command_log` con `result = 'pending'`.
- La PWA precachea todos sus assets, incluidos workers y WASM de PowerSync: sin eso la app no abre sin red.

## Resolución de conflictos

| Tipo de dato                   | Estrategia                                                                                                  | Ejemplo                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Transiciones de estado         | Validar contra la máquina de estados del servidor; si no aplica, rechazar                                   | Dos tablets mueven la misma OS            |
| Dinero (pagos, caja)           | Comandos aditivos, nunca un "set total"                                                                     | `RegisterPayment`                         |
| Stock                          | Movimientos aditivos; se permite negativo y se concilia ([RN-033](../business/business-rules.md#rn-033))    | Salida offline sin stock                  |
| Correlativos                   | Sin conflicto posible: serie exclusiva por terminal ([ADR-003](./adr/ADR-003-sunat-series-per-terminal.md)) | Boleta B002-00000123                      |
| Asignaciones (bahía, operario) | Primero en llegar al servidor; el segundo se rechaza si la bahía está ocupada                               | Dos operarios toman la misma OS           |
| Datos descriptivos             | Último en escribir gana, por hora del servidor                                                              | Teléfono del cliente                      |
| Altas duplicadas               | Unicidad de negocio en el servidor (placa por tenant); el duplicado se fusiona o se rechaza                 | Misma placa creada en dos tablets offline |

## Tiempo y orden

- `clientTs` es la hora del hecho (fecha de emisión del comprobante, inicio de una etapa).
- `serverTs` ordena la aplicación y se usa para auditoría.
- Si `clientTs` y `serverTs` difieren más de un umbral, se marca desfase de reloj en el dispositivo y se alerta al MGR.
- Solo se garantiza el orden dentro de un dispositivo (`deviceSeq`); entre dispositivos manda el orden de llegada.

## Archivos offline

Las fotos del check-in se guardan en una cola local de adjuntos (OPFS) y se suben con URL firmada al reconectar. El comando referencia el ID del adjunto, nunca el binario.

## Límites offline

- Operaciones solo online: [RN-044](../business/business-rules.md#rn-044).
- Duración máxima de una sesión offline y tamaño de los buckets: dependen de [OQ-007](../roadmap/open-questions.md#oq-007).
- Sesión de autenticación offline: [multitenancy-security](./multitenancy-security.md#sesión-offline).
- Versiones de comandos: la API acepta la versión actual y la anterior (N-1); un cliente más viejo debe actualizarse antes de subir.

## Pruebas exigidas

- E2E Playwright: OS creada sin red en la tablet A aparece en B y en el servidor tras reconectar, sin duplicados.
- Reenviar el mismo lote de comandos dos veces produce el mismo estado.
- Transición conflictiva entre dos dispositivos: uno se aplica y el otro queda rechazado y visible.

## Diagramas relacionados

- [seq-offline-sync.mmd](./diagrams/seq-offline-sync.mmd)
- [state-service-order.mmd](./diagrams/state-service-order.mmd)
