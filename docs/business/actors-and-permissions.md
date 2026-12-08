---
id: biz-actors-permissions
layer: business
status: draft
phase: cross-cutting
depends_on: [biz-glossary, biz-domain-modules]
summary: 'Actores, dispositivos y matriz RBAC por capacidad: dueño, encargado, cajero, operario, cliente final y operador de plataforma.'
---

# Actores y permisos

## Actores

| Código | Actor                        | Alcance                         | Identificación                                                                                           | Dispositivo típico                  |
| ------ | ---------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| OWN    | Dueño / admin del tenant     | Todas las sucursales del tenant | Email + contraseña                                                                                       | Móvil, PC                           |
| MGR    | Encargado de sucursal        | Sus sucursales asignadas        | Email + contraseña                                                                                       | Tablet, PC                          |
| CSH    | Cajero / recepcionista       | Su sucursal                     | Email + contraseña                                                                                       | PC o tablet de mostrador (terminal) |
| OPR    | Operario (técnico o lavador) | Su sucursal                     | PIN en tablet compartida; cuenta propia opcional [Supuesto: OQ-001](../roadmap/open-questions.md#oq-001) | Móvil propio o tablet compartida    |
| CUS    | Cliente final                | Solo su OS                      | Token de seguimiento, sin cuenta                                                                         | Móvil                               |
| PLT    | Operador de plataforma       | Tenants y planes                | Cuenta interna                                                                                           | PC                                  |

- Un usuario pertenece a un solo tenant. Su rol se asigna **por sucursal**: puede ser MGR en una y CSH en otra.
- Para MVP el conjunto de roles es fijo. Permisos configurables por tenant: post-MVP.
- Seguridad de cada identificación: [multitenancy-security](../architecture/multitenancy-security.md).

## Matriz de permisos

`✔` permitido · `◐` con condición (ver nota) · vacío: no permitido.

| Capacidad                                                                    | OWN | MGR | CSH | OPR | CUS | PLT |
| ---------------------------------------------------------------------------- | --- | --- | --- | --- | --- | --- |
| Crear tenant, gestionar plan                                                 |     |     |     |     |     | ✔   |
| Configurar tenant (series, logo, impuestos)                                  | ✔   |     |     |     |     |     |
| Crear sucursales, terminales y bahías                                        | ✔   |     |     |     |     |     |
| Gestionar usuarios y roles                                                   | ✔   | ◐¹  |     |     |     |     |
| Gestionar colaboradores y PIN                                                | ✔   | ✔   |     |     |     |     |
| Editar catálogo y precios                                                    | ✔   | ◐²  |     |     |     |     |
| Buscar y registrar clientes y vehículos                                      | ✔   | ✔   | ✔   |     |     |     |
| Check-in y crear OS                                                          | ✔   | ✔   | ✔   |     |     |     |
| Asignar bahía y operario                                                     | ✔   | ✔   | ✔   | ◐⁴  |     |     |
| Avanzar estado de OS, registrar consumo y fotos                              | ✔   | ✔   | ✔   | ✔   |     |     |
| Proponer adicionales                                                         | ✔   | ✔   | ✔   | ✔   |     |     |
| Aprobar adicionales                                                          |     |     | ◐⁵  |     | ✔   |     |
| Control de calidad ([Supuesto: OQ-016](../roadmap/open-questions.md#oq-016)) | ✔   | ✔   | ✔   | ✔   |     |     |
| Cancelar OS                                                                  | ✔   | ✔   |     |     |     |     |
| Ver tablero y modo TV                                                        | ✔   | ✔   | ✔   | ✔   |     |     |
| Ver seguimiento de su OS                                                     |     |     |     |     | ✔   |     |
| Abrir caja, cobrar, emitir boleta o factura                                  | ✔   | ✔   | ✔   |     |     |     |
| Aplicar descuento                                                            | ✔   | ✔   | ◐⁶  |     |     |     |
| Emitir nota de crédito o anular                                              | ✔   | ✔   |     |     |     |     |
| Cerrar caja con arqueo                                                       | ✔   | ✔   | ✔   |     |     |     |
| Registrar movimiento de caja                                                 | ✔   | ✔   | ✔   |     |     |     |
| Registrar egresos e ingresos (finanzas)                                      | ✔   | ✔   |     |     |     |     |
| Vender a crédito                                                             | ✔   | ✔   | ◐⁷  |     |     |     |
| Compras, recepción de mercadería                                             | ✔   | ✔   |     |     |     |     |
| Ajustes, mermas, conteo físico                                               | ✔   | ✔   |     |     |     |     |
| Transferencias entre sucursales                                              | ✔   | ◐⁸  |     |     |     |     |
| Marcar asistencia propia                                                     |     | ✔   | ✔   | ✔   |     |     |
| Ver monitoreo en vivo del personal                                           | ✔   | ✔   |     |     |     |     |
| Liquidar comisiones y adelantos                                              | ✔   | ✔   |     |     |     |     |
| Ver reportes de sucursal                                                     | ✔   | ✔   |     |     |     |     |
| Ver reportes consolidados del tenant                                         | ✔   |     |     |     |     |     |

Notas:

1. MGR gestiona solo CSH y OPR de sus sucursales; no puede crear OWN ni MGR ([RN-040](./business-rules.md#rn-040)).
2. Solo si OWN lo habilita para la sucursal.
3. (Sin uso) En el MVP el operario no hace recepción [Supuesto: OQ-001](../roadmap/open-questions.md#oq-001).
4. OPR solo puede tomar una OS libre para sí mismo.
5. CSH registra una aprobación presencial o telefónica del cliente ([RN-014](./business-rules.md#rn-014)).
6. Hasta el umbral sin aprobación ([RN-019](./business-rules.md#rn-019)).
7. Solo a clientes con línea de crédito ([RN-036](./business-rules.md#rn-036)).
8. Solo si la sucursal de origen es suya.

## Diagramas relacionados

- [uml-use-cases.mmd](./diagrams/uml-use-cases.mmd)
