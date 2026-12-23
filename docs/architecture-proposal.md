# Propuesta de Arquitectura: Plataforma POS & Bodega (Bazar / Supermercado)

Este documento resume la investigación técnica, arquitectura recomendada y mejoras clave antes de iniciar la implementación en el repositorio.

---

## 1. Visión General y Decisiones de Arquitectura

Para construir una plataforma robusta, escalable y con **foco total en seguridad e integridad de datos**, proponemos una arquitectura **BFF-First** respaldada por un **Monolito Modular Hexagonal** en NestJS, base de datos **PostgreSQL en 3ra Forma Normal (3NF)** y un cliente unificado **Web + iOS + Android** con **Expo (React Native)**.

```mermaid
flowchart TD
    subgraph Clientes["Clientes Multiplataforma (Expo: Web, iOS, Android)"]
        WEB["Web POS / Admin (Navegador + Lector USB HID / Cámara)"]
        MOB["App Móvil iOS & Android (Cámara Nativa QR/Barras)"]
    end

    subgraph InfraLocal["Docker Compose (local-dev)"]
        subgraph BFFPod["BFF NestJS (Arquitectura Hexagonal)"]
            API["Adaptadores de Entrada: REST Controllers, Guards RBAC, Rate Limit"]
            APP["Capa de Aplicación: Casos de Uso (POS, Bodega, RBAC, Config)"]
            DOM["Dominio Puro: Entidades, Value Objects, Reglas de Negocio"]
            OUT["Adaptadores de Salida: Repositorios SQL, Redis, Audit Logger"]
            API --> APP --> DOM
            APP --> OUT
        end
        PG[("PostgreSQL 16 (3NF + ACID + Ledger)")]
        RD[("Redis 7 (Sesiones, Refresh Tokens, Rate Limit, Idempotencia)")]
        OUT --> PG
        OUT --> RD
    end

    WEB -->|"HTTPS / Cookies HttpOnly"| API
    MOB -->|"HTTPS / Bearer + SecureStore"| API
```

### Mejoras Clave sobre la Idea Inicial

1. **Monolito Modular Hexagonal antes que Microservicios distribuidos**:
   - En un supermercado/minimarket, una venta en caja debe **crear la venta + registrar el pago + descontar inventario + escribir auditoría** de forma **atómica (ACID)**.
   - Un monolito modular hexagonal en NestJS corre en contenedores Docker (escalable horizontalmente como pods detrás de un balanceador), mantiene transacciones ACID nativas en PostgreSQL y, gracias a los puertos/adaptadores, permite extraer módulos a microservicios independientes en el futuro sin reescribir la lógica de negocio.
2. **Soporte Dual de Escaneo (QR + Códigos de Barras EAN-13/UPC + Lector USB HID)**:
   - Los productos comerciales traen códigos de barras (EAN-13/UPC), mientras que productos a granel, internos o bultos de bodega pueden usar QR.
   - En **Web POS**, el flujo debe soportar tanto **cámara** como **lectores láser/USB/Bluetooth** (que actúan como teclado rápido + `Enter`), permitiendo pasar productos a velocidad de supermercado real sin tocar el mouse.
3. **Modelo de Inventario tipo Kardex Inmutable (Append-Only Ledger)**:
   - Nunca sobrescribir el stock directamente sin rastro. Cada cambio genera un asiento inmutable en `inventory_movements` y actualiza el saldo en `stock_balances` dentro de la misma transacción con bloqueo de fila (`SELECT ... FOR UPDATE`), evitando **stock negativo por concurrencia** (dos cajas vendiendo la última unidad al mismo tiempo).
4. **Autorización de Supervisor en Caja (Sin cerrar sesión)**:
   - En POS reales, cuando un cajero necesita anular un ítem, aplicar un descuento especial o hacer devolución, el sistema solicita un **PIN o escaneo de gafete QR de un Supervisor**, registrando en auditoría tanto al cajero como al supervisor que autorizó.
5. **Idempotencia en Operaciones Críticas**:
   - Todas las peticiones de cobro (`POST /pos/sales`) y movimientos de bodega envían un header `Idempotency-Key` (UUID generado por el cliente). Si el Wi-Fi falla y se reintenta, el BFF garantiza que **jamás se cobre dos veces ni se descuente stock duplicado**.

---

## 2. Backend: NestJS BFF-First + Arquitectura Hexagonal

Toda la lógica de negocio, cálculo de precios, impuestos, validaciones de stock, permisos RBAC y auditoría viven **exclusivamente en el BFF**. El frontend nunca calcula totales autoritativos ni confía en precios enviados desde el cliente.

### Estructura Modular Hexagonal

```text
apps/bff/src/
├── shared/                      # Kernel compartido (Money VO, Result, Audit, Guards)
├── modules/
│   ├── auth/                    # Login, Refresh Rotation, PIN Supervisor, Sesiones
│   ├── rbac/                    # Roles, Permisos granulares, Políticas por sucursal
│   ├── catalog/                 # Productos, Categorías, Marcas, Códigos QR/Barras, Impuestos
│   ├── inventory/               # Bodegas, Kardex (Ledger), Recepción, Mermas, Alertas
│   ├── pos/                     # Turnos de Caja (Arqueo), Carrito/Checkout, Pagos, Anulaciones
│   ├── settings/                # Preferencias de usuario (Tema, Tamaño fuente), Config local
│   └── audit/                   # Bitácora inmutable de acciones críticas
```

Cada módulo sigue estrictamente las 3 capas hexagonales:
- **`domain/`**: Entidades, Value Objects (`Money`, `Barcode`, `Quantity`), Reglas de negocio y excepciones de dominio. **Cero dependencias de NestJS ni de ORM.**
- **`application/`**: Casos de uso (`CompleteSaleUseCase`, `RegisterStockEntryUseCase`) y **Puertos** (interfaces TypeScript para repositorios y servicios externos).
- **`infrastructure/`**: **Adaptadores de entrada** (Controllers REST, DTOs validados, Guards RBAC) y **Adaptadores de salida** (Repositorios PostgreSQL con **Prisma** o **Drizzle ORM**, caché en Redis).

> [!TIP]
> Recomendación de ORM: **Prisma** (con migraciones SQL versionadas + consultas `$transaction` con `$queryRaw` para `SELECT ... FOR UPDATE` cuando sea necesario) o **Drizzle ORM** (SQL-first, más liviano y control explícito de transacciones). Prisma acelera el desarrollo con tipado estricto y esquemas muy legibles; Drizzle da máximo control SQL.

---

## 3. Frontend: Expo (React Native + Web) + SOLID + Estilo Apple HIG

### Stack Multiplataforma
- **Framework**: **Expo (React Native + React Native Web)** con **Expo Router**.
  - Un solo código base que compila a **Web** (para cajas de escritorio/tablets), **iOS** y **Android** (para bodegueros escaneando en pasillos o caja móvil).
- **Arquitectura Frontend (SOLID + Feature-Sliced Design)**:
  - En lugar de componentes monolíticos, combinamos **SOLID** con **Feature-Sliced Design (FSD)**:
    - `shared/`: Design System Apple HIG (botones, tarjetas, inputs, modales), cliente HTTP hacia el BFF, tokens de tema y tipografía.
    - `entities/`: Modelos de vista y hooks de lectura (`product`, `sale`, `warehouse`, `user`).
    - `features/`: Acciones de usuario aisladas (`scan-barcode`, `checkout-payment`, `adjust-stock`, `switch-theme`, `scale-font`).
    - `widgets/`: Bloques compuestos (`PosCartPanel`, `QuickScannerBar`, `CashSessionSummary`).
    - `app/`: Rutas y layouts (Expo Router) protegidos según permisos RBAC recibidos del BFF.
  - **Estado**: **TanStack Query** para sincronización con el BFF + **Zustand** únicamente para estado local efímero (ej. ítems escaneados antes de confirmar o estado del escáner).

### Diseño Visual Estilo Apple (Human Interface Guidelines)
- **Tipografía**: Pila nativa de Apple (`SF Pro Display` / `SF Pro Text` vía `-apple-system, BlinkMacSystemFont`) en macOS/iOS/Web y fallback geométrico limpio (`Inter`) en Windows/Android.
- **Accesibilidad — Tamaño de Letra Dinámico (Dynamic Type)**:
  - Selector en el Panel de Configuración (`Pequeño 0.9x`, `Estándar 1.0x`, `Grande 1.15x`, `Extra Grande 1.3x`) sincronizado con `user_preferences` en PostgreSQL.
  - Todos los componentes tipográficos consumen un hook `useTypography()` basado en tokens escalables, manteniendo alineación y legibilidad incluso en modo Extra Grande (ideal para cajeros durante turnos largos).
- **Modo Claro / Oscuro / Automático (Sistema)**:
  - Paleta semántica inspirada en macOS/iOS:
    - **Claro**: Fondo `#F5F5F7`, tarjetas `#FFFFFF`, separadores `#E5E5EA`, acento `#007AFF`.
    - **Oscuro**: Fondo `#000000`, superficies elevadas `#1C1C1E` / `#2C2C2E`, separadores `#38383A`, acento `#0A84FF`.
  - Superficies limpias, sombras sutiles, bordes redondeados consistentes (`12px–16px`), feedback visual/sonoro inmediato al escanear un código.

---

## 4. Diseño de Base de Datos en 3ra Forma Normal (PostgreSQL)

El esquema cumple estrictamente **1NF, 2NF y 3NF**:
- **1NF**: Todos los atributos son atómicos (ej. los múltiples códigos QR/barras de un producto viven en `product_codes`, no en una columna separada por comas).
- **2NF**: Ningún atributo no clave depende parcialmente de una clave compuesta.
- **3NF**: Cero dependencias transitivas (ej. `products` referencia `category_id`, `brand_id`, `unit_id`, `tax_rate_id`; los datos de la categoría o tasa de impuesto no se duplican en `products`).
- **Excepción intencional de auditoría histórica**: En `sale_items`, `unit_price_snapshot` y `tax_rate_snapshot` son atributos **del hecho histórico de la venta** (dependen funcionalmente de `sale_item_id`, no del catálogo actual), por lo que mantienen 3NF y garantizan integridad contable si los precios cambian en el futuro.
- **Tipos de datos estrictos**: `NUMERIC(12,2)` para dinero (nunca `FLOAT`), `NUMERIC(12,3)` para cantidades (soporta gramos/kilos a granel), `TIMESTAMPTZ` para fechas, `UUID` para identificadores.

```mermaid
erDiagram
    branches ||--o{ warehouses : "tiene"
    branches ||--o{ cash_registers : "tiene"
    branches ||--o{ user_roles : "delimita"

    users ||--|| user_preferences : "configura"
    users ||--o{ user_roles : "asigna"
    roles ||--o{ user_roles : "otorga"
    roles ||--o{ role_permissions : "contiene"
    permissions ||--o{ role_permissions : "define"

    categories ||--o{ products : "agrupa"
    brands ||--o{ products : "identifica"
    units_of_measure ||--o{ products : "mide"
    tax_rates ||--o{ products : "grava"
    products ||--o{ product_codes : "tiene_codigos"

    warehouses ||--o{ stock_balances : "almacena"
    products ||--o{ stock_balances : "saldo_actual"
    warehouses ||--o{ inventory_movements : "registra"
    products ||--o{ inventory_movements : "movimiento"
    users ||--o{ inventory_movements : "ejecuta"

    cash_registers ||--o{ cash_sessions : "abre_turno"
    users ||--o{ cash_sessions : "opera"
    cash_sessions ||--o{ sales : "agrupa"
    sales ||--o{ sale_items : "detalla"
    products ||--o{ sale_items : "vendido_en"
    sales ||--o{ sale_payments : "pagada_con"
    payment_methods ||--o{ sale_payments : "medio"
```

### Resumen de Tablas Principales

| Dominio | Tablas | Propósito Clave |
| :--- | :--- | :--- |
| **Estructura** | `branches`, `warehouses`, `cash_registers` | Escalabilidad multi-sucursal, separación Bodega vs. Sala de Ventas, múltiples cajas. |
| **Usuarios & RBAC** | `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_preferences`, `refresh_tokens` | Control de acceso granular por rol y sucursal, preferencias de UI (tema, fuente) persistidas. |
| **Catálogo** | `categories`, `brands`, `units_of_measure`, `tax_rates`, `products`, `product_codes` | 3NF pura; soporte multi-código (EAN-13, QR interno, código proveedor) por producto. |
| **Bodega (WMS)** | `suppliers`, `stock_balances`, `inventory_movements` | Kardex inmutable (entradas, salidas por venta, mermas, ajustes, traspasos) + stock bloqueable para ACID. |
| **Caja (POS)** | `cash_sessions`, `payment_methods`, `sales`, `sale_items`, `sale_payments` | Arqueos de apertura/cierre, pagos mixtos, cálculo de vuelto, idempotencia y snapshots históricos. |
| **Seguridad** | `audit_logs` | Registro inmutable de acciones sensibles (anulaciones, cambios de rol, ajustes de stock). |

---

## 5. Seguridad e Integridad (Full Focus)

1. **Autenticación Robusta**:
   - Contraseñas hasheadas con **Argon2id**.
   - **Access Token JWT** de vida corta (15 min) + **Refresh Token** con rotación automática y revocación de familia completa ante reutilización sospechosa (almacenado en `refresh_tokens` / Redis).
   - **Web BFF**: Cookies `HttpOnly`, `Secure`, `SameSite=Strict` + token CSRF.
   - **Móvil**: Almacenamiento cifrado en Keychain/Keystore (`expo-secure-store`).
2. **RBAC Granular (Default Deny)**:
   - Roles base sugeridos: `SUPER_ADMIN`, `BRANCH_MANAGER`, `SUPERVISOR`, `CASHIER`, `WAREHOUSE_OPERATOR`, `AUDITOR`.
   - Permisos atómicos (`pos:sale:create`, `pos:sale:void`, `pos:session:open`, `inventory:entry:create`, `inventory:adjust`, `catalog:write`, `users:manage`, `audit:read`).
3. **Hardening del BFF**:
   - `Helmet`, CORS restringido por entorno, Rate Limiting distribuido con Redis (especialmente en `/auth/login` y validación de PIN).
   - Validación estricta de entrada (`whitelist: true`, `forbidNonWhitelisted: true`), prevención de Mass Assignment y SQL Injection.
4. **Integridad Financiera y de Stock**:
   - Transacciones ACID con `SELECT ... FOR UPDATE` sobre `stock_balances`.
   - Constraints `CHECK` en PostgreSQL (`quantity >= 0`, `amount > 0`, `total >= 0`).
   - Soft delete (`deleted_at`) en entidades maestras; registros financieros y de inventario **jamás se eliminan físicamente**.

---

## 6. Infraestructura Local con Docker (`local-dev/`)

Replicaremos un entorno tipo Kubernetes/Pods localmente usando Docker Compose:
- **`postgres`**: PostgreSQL 16 con inicialización automática desde `local-dev/db-init/` y volumen persistente.
- **`redis`**: Redis 7 para sesiones, rate limiting e idempotencia.
- **`bff`**: Contenedor NestJS (hot-reload en dev, multi-stage build optimizado para producción).
- **`web`**: Contenedor Expo Web / Metro bundler (o ejecución directa local conectada al BFF en Docker para desarrollo más ágil en macOS).
- **`pgadmin` / `adminer`** (opcional): Para inspeccionar tablas y relaciones 3NF visualmente.

---

## 7. Fases de Implementación Sugeridas

1. **Fase 1 — Infraestructura y Base de Datos 3NF**: `docker-compose.yml` en `local-dev/`, esquema SQL 3NF + migraciones + seeds de roles, permisos y usuario admin inicial.
2. **Fase 2 — BFF NestJS (Núcleo Hexagonal + Seguridad)**: Auth (Argon2id + Refresh Rotation), RBAC Guards, Auditoría, Configuración de usuario.
3. **Fase 3 — Módulos de Negocio en BFF**: Catálogo + códigos QR/barras, Bodega/Kardex transaccional, POS (turnos de caja, ventas atómicas, pagos mixtos, anulaciones con supervisor).
4. **Fase 4 — Frontend Expo (Web + Mobile) Estilo Apple HIG**: Design System (Claro/Oscuro + Dynamic Type), Login, Panel de Configuración y RBAC.
5. **Fase 5 — Flujos Core UI**: Interfaz de Cajero POS (escaneo QR/barras cámara + USB HID, carrito rápido, cobro y boleta) e Interfaz de Bodega (recepción, ajustes, alertas de stock, generador de QR).
