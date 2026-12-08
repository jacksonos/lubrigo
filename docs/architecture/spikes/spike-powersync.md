---
id: spike-powersync
layer: architecture
status: draft
phase: F0
depends_on: [adr-001, adr-002, arch-offline-sync, roadmap-f0-plan]
summary: "Resultados del spike de F0 etapa 0: PowerSync 1.29.1 + comandos. S1-S6 verdes en Chromium y Firefox; S7 pendiente en dispositivos reales."
---

# Spike: PowerSync (F0, etapa 0)

- **Fecha:** 2026-12-08
- **Código:** `spikes/powersync/` (desechable; instrucciones en su `README.md`)
- **Preguntas:** S1–S7 de [f0-plan](../../roadmap/f0-plan.md#etapa-0-spike-de-sincronización-time-box-2-semanas)
- **Versiones:** PowerSync Service 1.29.1 (autohospedado, almacenamiento en Postgres), `@powersync/web` 2.7.1, Postgres 17, Hono 5, postgres.js 4.2, Playwright 1.65.

## Resultado

| # | Pregunta | Resultado | Evidencia |
|---|---|---|---|
| S1 | OS offline en A llega a B y a Postgres sin duplicados | ✅ 10/10 en Chromium; ✅ Firefox | `e2e/sync.spec.ts` S1 |
| S2 | El checkpoint no pisa comandos pendientes | ✅ | S2+S5 y S2b |
| S3 | Subir solo comandos no deja estados huérfanos | ✅ 100 comandos, filas locales = filas del servidor | S3 |
| S4 | Aislamiento de tenants y sucursales en el sync | ✅ incluido un token con tenant B y sucursal de A | S4 |
| S5 | Comando rechazado visible y proyección revertida | ✅ conflicto de estado y placa duplicada | S2+S5, S5b |
| S6 | Tamaño local y sync inicial con datos realistas | ✅ ver medición | `e2e/sizing.spec.ts` |
| S7 | OPFS en Chrome Android y Safari iPad | ⏳ pendiente | Requiere dispositivos reales |

**Recomendación: go condicionado a S7.** El modelo de [ADR-002](../adr/ADR-002-command-event-writes.md) funciona sobre PowerSync sin pelear con el SDK. ADR-001 pasa a `Aceptado` cuando S7 confirme Safari iPad y Chrome Android.

## Medición S6

Datos: 20 000 vehículos del tenant + 5 400 OS de 90 días de la sucursal (≈ 25 400 filas). Escritorio, red local; **no** representa una tablet con 4G.

| Navegador | Sync inicial | BD local (OPFS) | Recarga hasta ver datos |
|---|---|---|---|
| Chromium | 6,9 s | 25,7 MB | 1,3 s |
| Firefox | 4,1 s | 25,7 MB | 1,0 s |

Subida de 100 comandos: 5–8 s (una petición HTTP por comando, ver hallazgo H6).

## Cómo quedó el patrón de escritura

1. El cliente inserta el comando en `command_log` con `result = 'pending'` y aplica la proyección optimista, en una sola transacción local.
2. El conector de subida recorre las transacciones CRUD, envía solo las filas `PUT` de `command_log` a `POST /commands` y completa la transacción. El CRUD de la proyección se descarta.
3. La API valida con el mismo `shared/domain.ts` del cliente y escribe la fila de `command_log` con `applied` o `rejected` en la misma transacción que el cambio.
4. El stream `device_commands` devuelve al dispositivo sus filas de `command_log`. Así el rechazo llega por sync y **no hace falta** una tabla local `rejected_commands`.
5. En el checkpoint, PowerSync reemplaza la proyección por el estado del servidor: lo rechazado desaparece solo.

## Hallazgos

| ID | Hallazgo | Impacto en el diseño |
|---|---|---|
| H1 | PowerSync declaró obsoletas las *sync rules*; lo vigente son **Sync Streams** (`edition: 3`, `auth.parameter()`, `IN` sobre arrays del JWT) | Cambiar "reglas de sync" por "sync streams" en offline-sync-design y multitenancy-security |
| H2 | Mientras la cola de subida no está vacía, el cliente **no aplica ningún checkpoint** (confirmado en S2b: tampoco llegan cambios de otras filas) | Un comando que la API no logra procesar bloquea todas las descargas del dispositivo. La API nunca debe responder error por una regla de negocio: rechaza con 200 y código. Hace falta alerta por antigüedad de la cola |
| H3 | Sin tiempo máximo, un `fetch` colgado (conexión medio caída) detiene la cola para siempre (reproducido en Firefox) | Toda petición del conector lleva `AbortSignal.timeout` |
| H4 | La cola cuenta operaciones CRUD, no comandos: cada comando suma 2 (comando + proyección) | La UI de "pendientes" cuenta filas `pending` de `command_log` |
| H5 | Offline, la app intenta cargar módulos del worker de PowerSync que no estaban en caché | El service worker de la PWA debe precachear todos los assets, incluidos workers y WASM. Probarlo con build de producción, no con el dev server |
| H6 | El SDK entrega una transacción por comando → una petición HTTP por comando | Agrupar con `getCrudBatch` en F0 etapa 5 |
| H7 | El rol de replicación necesita `BYPASSRLS`; el aislamiento en el sync depende solo de los streams | Confirma [multitenancy-security](../multitenancy-security.md#aislamiento-en-la-sincronización); el test S4 pasa a la suite permanente |
| H8 | El JWT de PowerSync debe tener `kid`, `aud`, `iat`, `exp` con vida ≤ 24 h (recomendado ≤ 60 min). Ed25519 vía JWKS funciona | Sin conexión no importa; al reconectar la tablet necesita la API para renovar el token antes de sincronizar |
| H9 | El almacenamiento de PowerSync puede vivir en el mismo Postgres 17 (otra base) | Válido para local; en producción, evaluar separarlo por carga |
| H10 | La emulación offline de Playwright en Firefox no corta el stream de descarga ya abierto | Artefacto de pruebas, no del producto. Chromium es la referencia para E2E offline |

## Límites del spike

- WebKit no se pudo correr: faltan librerías del sistema (requiere `sudo npx playwright install-deps`). No sustituye a S7 igual.
- Sin service worker ni build de producción: la app se probó servida por Vite.
- Token de desarrollo sin autenticación real (`POST /dev/token`); la auth real es la etapa 4.
- No se midió en red móvil ni en hardware de tablet.

## Para cerrar S7

1. Servir el spike por HTTPS accesible desde los dispositivos: OPFS exige contexto seguro y la IP de WSL no es alcanzable directamente desde la LAN.
2. Hacer configurables las URLs de API y PowerSync (hoy `localhost`).
3. En Safari iPad y Chrome Android: crear una OS offline, cerrar la pestaña, reabrir offline (persistencia en OPFS) y reconectar.
4. Anotar el resultado aquí y actualizar ADR-001.
