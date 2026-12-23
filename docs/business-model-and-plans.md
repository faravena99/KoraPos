# Modelo de Negocio Accesible (PyMEs / Almacenes) y Hoja de Ruta Técnica — Kora POS

> [!TIP]
> **Propuesta de valor central:** *"Fácil como un teléfono, rápido como un supermercado, barato para tu bolsillo y **tus datos siempre son tuyos** (en tu propio PC o respaldados en la nube)."*

---

## 1. Arquitectura de Planes Económicos (Enfocados en Almacenes, Bazares y Minimarkets)

Para pequeños y medianos negocios en Chile, el precio de entrada tiene que ser **menor a lo que pierden en un solo día por errores de caja o quiebres de stock**, y la opción de **instalación local en su propio PC** elimina tu costo de servidor nube para el segmento más sensible al precio.

| Plan | Público Objetivo | Precio Sugerido (CLP) | Dónde viven los datos | Qué incluye | Tu Costo Nube Estimado | Margen Bruto |
| :--- | :--- | :---: | :--- | :--- | :---: | :---: |
| **1. Plan Local PC** *(Soberanía Total)* | Bazar / almacén de barrio que no quiere depender de la nube | **\$9.990 / mes** *(o Licencia anual \$99.900)* | **100% en el PC del cliente** (funciona sin Internet) | 1 caja, bodega guiada, lector de barras, impresión térmica 80mm, arqueo Z, exportación Excel/CSV y respaldo automático a USB / carpeta Drive. | **\$0 / mes** | **~95%** |
| **2. Plan Barrio (Nube / Híbrido)** | Minimarket / botillería (1–2 cajas) que quiere ver ventas desde el celular | **\$19.990 / mes** *(~0,5 UF)* | **Nube Multi-Tenant** + respaldo descargable local + cola offline | Hasta 2 cajas, 5 usuarios RBAC, acceso del dueño desde el celular, Catálogo Maestro EAN-13, impresión 80mm, exportación contable en 1 clic. | **~\$1.200 / mes** *(compartido)* | **~92%** |
| **3. Plan Minimarket Pro** | Minimarket consolidado / supermercado pequeño | **\$34.990 / mes** *(~0,9 UF)* | **Nube Multi-Tenant** + respaldo cifrado + offline | Cajas ilimitadas (1 local), **Boleta Electrónica SII** (vía Outbox/DTE), márgenes y costos históricos, alertas de quiebre + **resumen diario por WhatsApp**. | **~\$4.500 / mes** *(incl. costo DTE)* | **~85%** |
| **4. Plan Cadena / Multi-Sucursal** | 2+ sucursales o distribuidora mediana | **\$59.990 / mes** *(incl. 2 locales; +\$22.990 extra)* | **Nube Multi-Tenant** con aislamiento estricto por sucursal | Todo lo de Pro + consolidación multi-sucursal, traspasos entre locales, auditoría forense completa e integración con terminal de pagos (Getnet/Transbank/MercadoPago). | **~\$8.000 / mes** | **~86%** |

### Ingresos complementarios (sin subir la mensualidad base)
1. **Instalación y puesta en marcha (Pago único opcional):** \$29.990 – \$49.990 CLP (instalación en el PC del local, configuración de impresora térmica 80mm, lector de barras y carga inicial).
2. **Kit Hardware "Caja Lista" (opcional):** Pistola código de barras USB + impresora térmica 80mm + gaveta con margen de 20%–30% (o convenio con proveedor local).
3. **Revenue Share de Pagos (escala media):** Al integrar terminales de pago (Transbank, Getnet, SumUp, MercadoPago), negocias comisión ISV por volumen transaccionado sin cobrarle extra al comerciante.

---

## 2. El Argumento de Venta Ganador: *"Tus Registros se Quedan Contigo"*

En comercios pequeños y medianos, existen **3 miedos reales** que frenan la compra de un POS:
1. *"¿Qué pasa si se corta Internet en el barrio? No puedo parar la fila."*
2. *"¿Y si algún día cierro o cambio de sistema? Me secuestran mis ventas y mi inventario."*
3. *"No quiero pagar una fortuna todos los meses por usar mi propia información."*

### Cómo lo convertimos en una ventaja técnica y comercial real

```mermaid
flowchart LR
    subgraph LocalPC["Modalidad A: Kora POS en el PC del Cliente ($9.990/mes)"]
        UI1["Caja + Bodega (Navegador / App Local)"] --> BFF1["Kora BFF Local"]
        BFF1 --> DB1[("PostgreSQL Local en el PC")]
        DB1 --> BK1["Respaldo Automático Diario (Carpeta local / USB / Google Drive)"]
        DB1 --> EXP1["Exportación 1-Clic: Ventas CSV, Kardex CSV, Cierres Z, Backup Completo"]
    end

    subgraph CloudMT["Modalidad B: Kora POS Nube Multi-Tenant ($19.990+ /mes)"]
        UI2["Caja con Cola Offline + Celular del Dueño"] --> BFF2["Kora BFF Multi-Tenant (RLS)"]
        BFF2 --> DB2[("PostgreSQL Multi-Tenant Compartido")]
        DB2 --> EXP2["Misma Exportación 1-Clic: Tus datos siempre descargables"]
        BFF2 --> EXT["SII Boleta (Outbox+DLQ) & Resumen WhatsApp"]
    end
```

- **Instalación en el PC del cliente (2 niveles de evolución):**
  - **Nivel 1 (Inmediato — listo para pilotos hoy):** Paquete `kora-local-installer` (script guiado de 1 clic para Windows/macOS sobre Docker o Node+PostgreSQL local) que deja Kora POS funcionando en `http://localhost:8081` con respaldo automático programado a una carpeta elegida por el dueño (ej. pendrive o Google Drive).
  - **Nivel 2 (Masificación comercial):** Empaquetado nativo en instalador `.exe` / `.dmg` ligero (Electron/Tauri + PostgreSQL/PGlite embebido), donde el dueño hace doble clic *"Siguiente -> Siguiente -> Listo"* sin saber qué es Docker.
- **Soberanía de Datos visible en la app (en TODOS los planes):**
  - Nueva sección **"Mis Registros y Respaldos"** dentro de Ajustes: el dueño puede descargar en cualquier momento sus **Ventas (Excel/CSV para el contador)**, **Inventario y Kardex**, **Arqueos de Caja Z** y un **Respaldo íntegro de su negocio (JSON/SQL)** en 1 clic. Mostrar ese botón en una demo presencial genera confianza inmediata.

---

## 3. Plan de Implementación Técnica en 3 Fases

Ordenado para poder **salir a vender pilotos reales desde el cierre de la Fase 1** y luego escalar sin rehacer arquitectura:

```mermaid
flowchart TD
    F1["Fase 1: Listo para Vender en PC Local y Pilotos<br/>• Exportación de registros (CSV/Excel + Backup completo)<br/>• Ticket térmico 80mm (Venta + Cierre Z)<br/>• Modo Offline-First en Caja (cola + Idempotency-Key)<br/>• Paquete Instalador Local PC (Windows/macOS)"]
    F2["Fase 2: Escala Barata (Multi-Tenant + Planes + Catálogo)<br/>• Tabla tenants + tenant_id + PostgreSQL RLS<br/>• Límites por plan (LOCAL_PC / BARRIO / PRO / CADENA)<br/>• Catálogo Maestro EAN-13 chileno (autocompletado al pistolear)"]
    F3["Fase 3: Retención y Monetización Avanzada<br/>• Adaptador DTE SII (OpenFactura/SimpleAPI) en Outbox EDA<br/>• Resumen diario automático por WhatsApp al dueño<br/>• Puerto de pagos integrados (Transbank / Getnet / MercadoPago)"]
    F1 --> F2 --> F3
```

### Detalle de cada fase

#### Fase 1 — Soberanía de Datos, Caja Real e Instalador Local PC *(Inmediata)*
1. **Módulo `exports` en BFF + UI "Mis Registros y Respaldos" en Ajustes:**
   - `GET /api/v1/exports/sales.csv` (boletas, neto, IVA, total, medio de pago, cajero, estado — listo para Excel/contador).
   - `GET /api/v1/exports/inventory.csv` (stock sala + bodega, costos, valorización y alertas de reposición).
   - `GET /api/v1/exports/sessions.csv` (historial de aperturas y cierres Z con diferencias de efectivo y tarjeta).
   - `GET /api/v1/exports/backup.json` (respaldo íntegro descargable del negocio para que el cliente conserve sus registros).
   - Protegido con `JwtAuthGuard`, `PermissionsGuard` (`reports:read`) y aislamiento por sucursal (`branchIds`).
2. **Impresión de Ticket Térmico 80mm (Web/PC):**
   - Componente imprimible estilo boleta térmica 80mm (`@media print` optimizado para impresoras Epson/Xprinter/Bixolon) disponible al confirmar una venta y al cerrar un turno (Reporte Z).
3. **Cola Offline-First en Caja (`PosScreen` + `bffClient`):**
   - Si se corta Internet mientras el cajero cobra en efectivo, la venta se encola localmente con su `Idempotency-Key` UUID y banner claro *"Modo sin conexión: X ventas pendientes de sincronizar"*, enviándose automáticamente al BFF cuando vuelve la red sin riesgo de cobro doble.
4. **Paquete `local-pc/` para instalación en el PC del cliente:**
   - Scripts de arranque + respaldo automático de PostgreSQL (`pg_dump` rotativo en carpeta `backups/` configurable hacia USB o Google Drive) + guía simple de instalación para técnicos/dueños.

#### Fase 2 — Multi-Tenant Económico (RLS), Planes y Catálogo Maestro EAN-13
1. **Migración `06_multitenant_and_plans.sql`:**
   - Tablas `tenants` y `subscription_plans` (`LOCAL_PC`, `BARRIO`, `PRO`, `CADENA`) con límites configurables (`max_registers`, `max_users`, `max_branches`, `features` JSONB).
   - Columna `tenant_id` en entidades raíz + políticas **PostgreSQL Row-Level Security (RLS)** + resolución de `tenantId` desde JWT en el BFF.
   - Guard `@RequireFeature(...)` / validación de cupos de plan al crear cajas, usuarios o sucursales.
2. **Catálogo Maestro EAN-13 (`master_catalog_products`):**
   - Precarga de productos chilenos de alta rotación (bebidas, abarrotes, lácteos, panadería, aseo) para que al pistolear un código nuevo en Bodega, Kora POS sugiera automáticamente nombre, marca, categoría y unidad.

#### Fase 3 — Motor Tributario SII (DTE), WhatsApp y Pagos Integrados
1. **Puerto Hexagonal `DteProviderPort`:**
   - Conectado directamente al consumidor `billing-dte-consumer` del `OutboxRelayService` ya operativo.
   - Adaptador `SandboxDteAdapter` + plantilla lista para **OpenFactura / SimpleAPI / LibreDTE** con generación de timbre TED, almacenamiento de folio fiscal y reintento automático vía DLQ si el SII está caído.
2. **Resumen Diario para el Dueño (WhatsApp / Email):**
   - Endpoint y tarea programada que compila ventas del día, margen estimado, diferencias de caja y lista de reposición para enviar por WhatsApp Business API o enlace directo.
3. **Puerto de Pagos Integrados (`PaymentTerminalPort`):**
   - Interfaz hexagonal para enviar monto directo a terminales físicos (Transbank POS Integrado / Getnet / MercadoPago Point) eliminando el error humano de digitación en la maquinita.

---

## 4. Próximo paso sugerido

Si apruebas este enfoque de planes económicos + soberanía de datos local, **empezamos de inmediato implementando la Fase 1 completa** (Exportación de registros CSV/Backup + Ticket Térmico 80mm + Cola Offline-First en Caja + Kit de instalación y respaldo local PC), probada y lista para subir a GitHub y mostrar en tu demo.
