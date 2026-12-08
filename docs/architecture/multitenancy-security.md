---
id: arch-multitenancy-security
layer: architecture
status: draft
phase: F0
depends_on: [biz-actors-permissions, biz-rules, adr-001]
summary: 'Aislamiento por tenant_id y RLS, aislamiento en el sync, autenticación, sesión offline, PIN de operario, tokens públicos y Ley 29733.'
---

# Multi-tenancy y seguridad

Actores y matriz RBAC: [actors-and-permissions](../business/actors-and-permissions.md).

## Aislamiento de datos

- Toda tabla de un tenant tiene `tenant_id NOT NULL`, RLS habilitado y forzado (`ENABLE` + `FORCE`) y una política `tenant_isolation`.
- La API se conecta con un rol sin `BYPASSRLS` y fija `SET LOCAL app.tenant_id` en cada transacción a partir del JWT. Las migraciones usan un rol propietario distinto.
- El alcance por sucursal se aplica en la capa de autorización de la API. RLS por sucursal queda como mejora futura.
- Un test recorre el catálogo de Postgres y falla si una tabla con `tenant_id` no tiene RLS forzado.
- Las FK entre tablas de un tenant incluyen `tenant_id` (FK compuesta), para que una fila nunca apunte a otro tenant.

## Aislamiento en la sincronización

- PowerSync replica con un rol de replicación que **no** pasa por RLS. Ahí el aislamiento depende de los Sync Streams parametrizados con claims firmados del JWT (`tenant_id`, `branch_ids`, `device_id`).
- Los Sync Streams se versionan en `packages/sync`. Un test de integración verifica que un dispositivo del tenant A nunca recibe filas del tenant B ni de sucursales no asignadas.
- La API emite el token de PowerSync con vida corta; se renueva mientras haya conexión.

## Autenticación

| Sujeto                             | Mecanismo                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Usuario (OWN, MGR, CSH)            | Email y contraseña con argon2id; access token JWT de vida corta; refresh token rotado con detección de reuso |
| Dispositivo                        | Registrado por OWN o MGR; credencial propia ligada al `device_id`; revocable                                 |
| Operario en dispositivo compartido | Nombre + PIN sobre la sesión del dispositivo ([RN-041](../business/business-rules.md#rn-041))                |
| Cliente final                      | Token de seguimiento; sin cuenta                                                                             |
| Operador de plataforma             | Cuenta interna con 2FA; panel separado                                                                       |

- Al desactivar un usuario se revocan sus sesiones y sus permisos cacheados ([redis-strategy](./redis-strategy.md)).
- Toda ruta de la API declara los roles permitidos; un test de escaneo de rutas lo exige.
- Escalamiento de privilegios: [RN-040](../business/business-rules.md#rn-040).

## Sesión offline

- Sin conexión, la app sigue operando con la última sesión válida del dispositivo. Los comandos se firman con el actor local y se validan al subir.
- Al reconectar se renueva la sesión antes de subir. Si el usuario o el dispositivo fueron revocados, los comandos pendientes se rechazan y quedan para revisión del MGR.
- Tiempo máximo offline antes de exigir reautenticación: 72 horas [Supuesto: OQ-007](../roadmap/open-questions.md#oq-007).

## PIN de operario

- Para poder verificar el PIN sin conexión, el dispositivo guarda los hashes (argon2id, parámetros de un dispositivo móvil) de los operarios de su sucursal.
- Riesgo: un PIN corto se puede atacar por fuerza bruta offline si alguien extrae la BD local. Mitigaciones:
  - Bloqueo por dispositivo.
  - Hashes solo de la sucursal del dispositivo.
  - El PIN solo autoriza acciones de operario (nunca cobro, anulación ni configuración).
  - Rotación obligatoria si se pierde un dispositivo, y revocación remota del dispositivo.
- Todo comando lleva `actorId` del operario identificado ([RN-004](../business/business-rules.md#rn-004)).

## Token de seguimiento público

- 128 bits de un CSPRNG, generado en el dispositivo (sirve offline). En el servidor se guarda solo su SHA-256.
- Solo lectura, salvo aprobar o rechazar adicionales. Sin datos personales. Expira según [RN-018](../business/business-rules.md#rn-018).
- Rate limit por IP; ante un token inválido, la respuesta es la misma que ante uno vencido (no revela si existe).

## Operador de plataforma

Por defecto no tiene acceso a datos operativos de los tenants. Solo entra para soporte con un acceso explícito, limitado en el tiempo y auditado. Es un default de diseño a confirmar con negocio.

## Secretos e integraciones

- Las credenciales de OSE/PSE de cada tenant se cifran en reposo (cifrado de sobre). Si además se necesita certificado digital o clave SOL, depende del proveedor: [OQ-004](../roadmap/open-questions.md#oq-004).
- Integraciones externas (OSE/PSE, DNI/RUC, WhatsApp) solo desde la API o los workers.

## Datos personales (Ley 29733)

- LubriFlow actúa como encargado del tratamiento; cada tenant es el titular del banco de datos. Evaluar la inscripción de bancos de datos ante la autoridad (ANPD).
- Mínimo necesario: la selfie de marcación se guarda con retención limitada; la geolocalización solo en el evento de marcación ([RN-042](../business/business-rules.md#rn-042)).
- Se registra el consentimiento para avisos por WhatsApp; derechos ARCO por solicitud ([RN-043](../business/business-rules.md#rn-043)).
- Auditoría inmutable de accesos y cambios a datos personales.

## Diagramas relacionados

- [c4-container.mmd](./diagrams/c4-container.mmd)
- [erd-core.mmd](./diagrams/erd-core.mmd)
- [seq-checkin-to-tracking.mmd](./diagrams/seq-checkin-to-tracking.mmd)
