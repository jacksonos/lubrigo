---
id: vision
layer: roadmap
status: draft
phase: cross-cutting
depends_on: []
summary: 'Brainstorm fundacional (histórico). Ya no es fuente de verdad: la reemplazan los archivos modulares listados en INDEX.md.'
---

# LubriFlow (remake) — Brainstorming: mapa de dominio + roadmap

## Contexto

SaaS PWA multi-negocio para lubricentros **y** lavados de autos (ambos desde el MVP), para Perú (S/, IGV 18%, SUNAT).
Pasa a digital los flujos que hoy se llevan en cuaderno, Excel y WhatsApp: órdenes de servicio, inventario, ventas, caja, egresos e ingresos, colaboradores y seguimiento en tiempo real.
Se empieza **de cero**: no se reutiliza código ni specs de `~/micheldev-projects/lubriflow`, y **no se usa OpenSpec**.
Requisitos duros:

- **Offline crítico**: el taller opera sin internet.
- **Tiempo real** entre dispositivos.
- **Seguimiento público** para el dueño del auto.

Este documento (dominio, roadmap y preguntas abiertas) es la base para planificar la Fase 0.

---

## 1. Actores

| Actor                              | Qué hace                                                | Dispositivo típico                     |
| ---------------------------------- | ------------------------------------------------------- | -------------------------------------- |
| Dueño / admin del negocio (tenant) | Configura, ve reportes, finanzas, multi-sucursal        | Móvil / PC                             |
| Encargado de sucursal              | Supervisa el tablero, caja, inventario y personal       | Tablet / PC                            |
| Cajero / recepcionista             | Recibe vehículos, cobra, emite comprobantes             | PC / tablet en mostrador               |
| Operario (técnico o lavador)       | Toma órdenes, marca avances, registra consumo y fotos   | Móvil propio o tablet compartida (PIN) |
| Cliente final                      | Ve el estado de su vehículo por link/QR y recibe avisos | Móvil, sin cuenta                      |
| Operador de plataforma (nosotros)  | Alta de tenants, planes, soporte                        | Panel interno                          |

## 2. Mapa de dominio (módulos)

### Núcleo operativo

1. **Clientes y vehículos**
   - La placa es la clave de búsqueda. Datos del vehículo: marca, modelo, año, motor, VIN, tipo (auto, SUV, camioneta, moto) y km.
   - Cliente: persona (DNI) o empresa (RUC), con autocompletado por consulta DNI/RUC. Un vehículo puede tener varios conductores.
   - Historial completo por vehículo. Próximo mantenimiento calculado por km o por fecha.
2. **Catálogo**
   - Servicios: cambio de aceite, filtros, engrase, lavado básico, full o salón, encerado, etc.
   - Productos: aceite con viscosidad y spec; filtros con compatibilidad por vehículo.
   - Combos o paquetes.
   - **Precio por tipo de vehículo**, clave en lavado.
   - Receta de consumo por servicio: insumos de lavado y litros de aceite.
3. **Orden de servicio (OS)**: el corazón del sistema.
   - Recepción (check-in): km, nivel de combustible, fotos de daños previos, objetos de valor, firma digital y checklist multipunto.
   - Estados: `Recibido → En cola → En proceso → Control de calidad → Listo → Entregado` (o `Cancelado`).
   - Asignación a **bahía** y a **operario(s)**, con un timer por etapa.
   - Adicionales detectados (por ejemplo, "filtro de aire sucio"): el cliente los aprueba desde el link de seguimiento.
   - Al cerrar la OS se descuentan productos e insumos del stock y se pasa a cobro.
4. **Tablero en tiempo real**
   - Kanban por estado y por bahía, con tiempos de espera y alertas cuando una OS lleva mucho tiempo.
   - Modo TV para la sala de espera, con placas parcialmente ocultas.
5. **Seguimiento público**
   - Link o QR con token no adivinable: estado, ETA, fotos y aprobación de adicionales.
   - Aviso "listo para recoger" por WhatsApp. En el MVP se usa click-to-chat; la API de WhatsApp Business viene después.

### Comercial y dinero

6. **Ventas / POS**
   - Cobro de una OS o venta de mostrador sin OS.
   - Pagos mixtos: efectivo, Yape/Plin, tarjeta y transferencia.
   - Descuentos con permiso; crédito a empresas o flotas.
7. **Facturación electrónica SUNAT**
   - Boleta, factura, nota de crédito y resumen diario, emitidos vía **OSE/PSE por API**. No integramos SUNAT directo.
   - El proveedor se elige más adelante.
8. **Caja**
   - Apertura con fondo, movimientos (ingresos y egresos de caja), cierre con arqueo por método de pago, diferencias y quién cerró.
9. **Finanzas**
   - Egresos categorizados: alquiler, servicios, sueldos, compras; también gastos recurrentes.
   - Otros ingresos.
   - Cuentas por cobrar (flotas) y por pagar (proveedores).
   - Estado de resultados simple y flujo de caja.

### Inventario y compras

10. **Inventario**
    - Stock por sucursal y kardex valorizado (costo promedio).
    - **Unidades fraccionables**: aceite a granel (cilindro de 208 L vendido por litro) y galón frente a cuarto de galón.
    - Ajustes, mermas, transferencias entre sucursales, conteo físico, mínimos y alertas.
11. **Compras y proveedores**
    - Orden de compra, recepción (entrada a stock), factura del proveedor y cuenta por pagar.

### Personas

12. **Colaboradores**
    - Ficha, rol, sucursal, turnos y PIN para tablet compartida.
    - **Comisiones** por servicio (porcentaje o monto fijo, repartible entre varios operarios), propinas, adelantos y liquidación semanal o quincenal.
    - Esto **no** es la planilla legal.
13. **Asistencia y monitoreo en tiempo real**
    - Marcación de entrada y salida con QR de la sucursal, geocerca o selfie (configurable).
    - Panel en vivo: quién está presente, en qué OS o bahía trabaja, tiempo en la tarea y tiempo ocioso.
    - Productividad: autos atendidos y tiempo promedio por servicio.
    - Cumplir la Ley 29733 de datos personales: no hacer rastreo continuo por GPS, solo eventos de marcación.

### Transversales

14. **Reportes y dashboard**
    - Ventas por día, servicio, operario y sucursal; ticket promedio; autos por día; margen por producto; tasa de retorno de clientes.
15. **Plataforma SaaS**
    - Tenants, sucursales, usuarios, roles y permisos.
    - Planes y suscripción, onboarding autoservicio, auditoría (quién hizo qué) y configuración por tenant (series, impuestos, logo).
16. **Post-MVP / crecimiento**
    - Recordatorios automáticos de mantenimiento.
    - Fidelización: puntos o "el 6.º lavado gratis".
    - **Membresías de lavado ilimitado**.
    - Citas y reservas, portal de flotas y app de cliente.

## 3. Flujo principal (recepción → entrega)

```
Placa → (vehículo existe? sí: historial + sugerencias | no: alta rápida)
  → elegir servicios/combos (precio según tipo de vehículo)
  → check-in (km, fotos, firma) → OS "En cola" + link de seguimiento enviado
  → operario toma OS / asignación a bahía → "En proceso" (timer)
  → registra consumo real, adicionales → cliente aprueba en el link
  → control de calidad → "Listo" → aviso WhatsApp
  → cobro en POS (pago mixto) → boleta/factura → "Entregado"
  → stock descontado, comisión generada, próximo mantenimiento agendado
```

## 4. Stack recomendado

Con offline crítico, tiempo real y multi-tenant, la decisión que manda es el **motor de sincronización local-first**.

| Capa                   | Elección                                            | Por qué                                                                                     |
| ---------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Lenguaje               | TypeScript en todo el stack (monorepo pnpm)         | Tipos compartidos y un solo lenguaje                                                        |
| Frontend               | React + Vite + vite-plugin-pwa, Tailwind, shadcn/ui | PWA instalable y madura                                                                     |
| BD local               | SQLite (WASM, OPFS) en el navegador                 | Consultas reales offline, no solo caché                                                     |
| Sync                   | **PowerSync** (Postgres ↔ SQLite, autohospedable)   | Sync rules por tenant y sucursal, realtime incluido, cola de escrituras offline             |
| Backend                | Node + **Hono** (API REST para escrituras y lógica) | Liviano; valida cada escritura que sube desde el dispositivo                                |
| BD central             | PostgreSQL con `tenant_id` en todo y RLS            | Aislamiento fuerte entre tenants                                                            |
| Caché y estado efímero | **Redis**                                           | Caché del servidor, rate limiting, locks, pub/sub (detalle abajo)                           |
| Jobs                   | **BullMQ sobre Redis**                              | Envío a la OSE, reintentos con backoff, recordatorios, cron; aprovecha el Redis ya presente |
| Archivos               | Almacenamiento S3-compatible                        | Fotos de check-in, logos, PDF de comprobantes                                               |
| Mensajería             | WhatsApp click-to-chat, luego WhatsApp Cloud API    | Canal natural en Perú                                                                       |

Alternativas: ElectricSQL o Zero en lugar de PowerSync; Supabase como Postgres gestionado (compatible con PowerSync). Se decide con una prueba de concepto (spike) en la Fase 0.

**Rol de Redis**

Redis acelera el servidor; la caché del dispositivo sigue siendo el SQLite local.

| Uso                         | Qué guarda                                                                                       | Invalidación / TTL                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Caché de lecturas calientes | Configuración del tenant, catálogo y precios por sucursal, permisos por rol                      | Se borra al escribir (en la API); TTL de respaldo de 10 min        |
| Caché de terceros           | Consultas DNI/RUC, tokens de la OSE                                                              | TTL largo (DNI/RUC: días), así se ahorra costo por consulta        |
| Seguimiento público         | Snapshot de la OS que se sirve por token                                                         | Se actualiza en cada cambio de estado; expira al entregar + N días |
| Dashboards y reportes       | Agregados del día por sucursal                                                                   | TTL corto (1–5 min) o recálculo por evento                         |
| Rate limiting y seguridad   | Intentos de login y de PIN, bloqueos, límite del endpoint público                                | Ventanas deslizantes                                               |
| Locks distribuidos          | Asignación de correlativos, cierre de caja, procesamiento de comandos de sync idempotente        | Lock con TTL                                                       |
| Pub/Sub                     | Difusión de cambios de OS a las instancias de la API → SSE del seguimiento público y del modo TV | Sin persistencia                                                   |
| Colas                       | BullMQ (ver tabla)                                                                               | Se persiste con AOF                                                |

Convenciones:

- Claves con namespace `t:{tenantId}:b:{branchId}:<recurso>`, para evitar fugas entre tenants e invalidar por prefijo.
- Redis **nunca** es fuente de verdad: si se cae, la API lee de Postgres. Las colas usan AOF para no perder jobs de facturación.
- Localmente corre en docker-compose junto a Postgres. En producción, Redis gestionado (Upstash, Redis Cloud o ElastiCache) o un contenedor propio con persistencia.

**Reglas de diseño offline** (lo más difícil del proyecto):

- Las escrituras se modelan como **comandos o eventos** ("agregar ítem a OS", "registrar pago") y no como sobrescritura de filas. Así se evitan conflictos de "último que escribe gana" en dinero y stock.
- IDs generados en el cliente (UUIDv7).
- **El stock puede quedar negativo** mientras se está offline; se concilia y se alerta al sincronizar.
- **Correlativos SUNAT**: una serie por punto de emisión o dispositivo (B001, B002…) para numerar offline sin choques. El envío a la OSE se encola y se manda al reconectar, dentro del plazo legal (verificar el plazo vigente).
- Las operaciones sensibles requieren conexión: anular comprobantes, cerrar caja con arqueo, cambiar precios.
- El seguimiento público y los reportes globales se sirven desde el servidor (online).

## 5. Roadmap

| Fase                       | Contenido                                                                                                                                                                                                                                             | Resultado                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **F0 Fundaciones**         | Monorepo, CI, docker-compose (Postgres + Redis), capa de caché con namespace por tenant, rate limiting, BullMQ, auth, tenants, sucursales, roles, PIN de operario, shell PWA, **spike de sync offline** (PowerSync + escritura validada + reconexión) | Esqueleto que sincroniza offline ↔ online       |
| **F1 Operación**           | Clientes y vehículos, catálogo con precio por tipo, OS completa con check-in y fotos, tablero en tiempo real, seguimiento público y WhatsApp click-to-chat                                                                                            | El taller deja el cuaderno                      |
| **F2 Cobro**               | POS, pagos mixtos, caja (apertura, cierre, arqueo), comprobantes SUNAT vía OSE/PSE, consulta DNI/RUC                                                                                                                                                  | **MVP piloto**: se puede operar un día completo |
| **F3 Inventario**          | Stock, kardex, fraccionables, compras, proveedores, consumo automático desde la OS, alertas                                                                                                                                                           | Control de mermas y costos                      |
| **F4 Personas**            | Asistencia, monitoreo en vivo, comisiones y liquidación, productividad                                                                                                                                                                                | Pago justo y visibilidad del personal           |
| **F5 Finanzas y reportes** | Egresos, CxC y CxP, estado de resultados, dashboards por sucursal                                                                                                                                                                                     | El dueño ve el negocio desde el celular         |
| **F6 SaaS comercial**      | Planes, cobro de suscripción, onboarding autoservicio, panel de plataforma                                                                                                                                                                            | Vender a más negocios                           |
| **F7 Crecimiento**         | Recordatorios automáticos (WhatsApp API), fidelización, membresías de lavado, citas, flotas                                                                                                                                                           | Retención e ingresos recurrentes                |

La meta del piloto con 1 o 2 negocios reales es tener F0 a F2 listas. F3 entra inmediatamente después.

## 6. Preguntas abiertas (validar con negocios reales)

- ¿Cuántos operarios tienen móvil propio y cuántos usarían una tablet compartida?
- ¿Las comisiones son por servicio, por porcentaje de la venta o mixtas? ¿Se reparten?
- ¿Venden aceite a granel? ¿Manejan lotes o vencimientos de insumos?
- ¿Qué proveedor OSE/PSE usan hoy? ¿Emiten boletas offline hoy?
- ¿Trabajan con flotas o empresas a crédito?
- ¿Lavado por turno, de corrido o con cita? ¿Los clientes esperan en el local?
- ¿Qué tan seguido se cae el internet y por cuánto tiempo? (dimensiona la exigencia offline)
- Modelo de precio del SaaS: ¿por sucursal, por usuario o por volumen de OS?

## 7. Verificación de esta fase

- Revisar el documento con 2 o 3 dueños de lubricentro o lavado; ajustar módulos y prioridades según sus respuestas a la sección 6.
- Criterio de salida de F0: una OS creada sin red en la tablet A aparece en la tablet B y en el servidor al reconectar, sin duplicados ni pérdida de datos. Esto se demuestra con un test E2E (Playwright, simulando offline).
- Criterio de Redis en F0: con Redis detenido, la API sigue respondiendo (lee de Postgres) y los jobs pendientes se reanudan al volver Redis. Un test de integración verifica que una clave cacheada de un tenant no se puede leer desde otro.
