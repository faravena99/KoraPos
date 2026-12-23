# Análisis Arquitectónico y Hoja de Ruta Evolutiva — Kora POS

Este documento analiza en profundidad los 6 ejes clave para evolucionar **Kora POS** hacia un producto retail de grado industrial: **sencillo por fuera para cualquier usuario, potente y resiliente por dentro**.

---

## 1. Concurrencia Multi-Pantalla, Idempotencia y Arquitectura Orientada a Eventos (Pub/Sub + DLQ)

### Estado actual (Qué ya está protegido vs. Dónde están los límites)
- **Ya protegido hoy**:
  - **Concurrencia en stock**: En `pos.service.ts` e `inventory.service.ts`, cada venta o traspaso ordena los `product_id` determinísticamente y aplica bloqueo pesimista `SELECT ... FOR UPDATE` dentro de una transacción ACID en PostgreSQL. Si 2 cajas intentan vender la última unidad al mismo milisegundo, una completa la venta y la segunda recibe un rechazo limpio (*stock insuficiente*), sin deadlocks ni stock negativo.
  - **Idempotencia HTTP**: `POST /pos/sales` valida `Idempotency-Key` en la tabla `idempotency_records`, evitando cobros dobles por doble clic o microcortes de Wi-Fi.
- **Límites al escalar a múltiples pantallas y servicios**:
  - Hoy, si una caja vende un producto, las demás pantallas (otras cajas o bodega) no ven el nuevo stock hasta que recargan.
  - Si en el futuro sumamos **Boleta Electrónica SII**, **cálculo de reportería**, **notificaciones de quiebre de stock** o **sincronización contable**, ejecutar todo de forma síncrona dentro del `POST /pos/sales` volvería lenta la caja y haría que una caída del SII bloquee las ventas.

### Solución recomendada: Transactional Outbox + Pub/Sub por Tópicos + DLQ

Para combinar **consistencia ACID inmediata en caja** con **procesos internos complejos y tolerantes a fallos**, incorporamos el patrón **Transactional Outbox** detrás de un puerto hexagonal `EventBusPort`:

```mermaid
flowchart LR
    subgraph BFF["NestJS BFF (Transaccion ACID en PostgreSQL)"]
        POS["PosService / UseCase"] -->|"1. Tx ACID"| DB[("sales + stock_balances + inventory_movements + outbox_events")]
    end

    subgraph Relay["Outbox Relay Worker"]
        DB -->|"2. Poll / LISTEN"| PUB["EventBusPort (Pub/Sub Publisher)"]
    end

    subgraph Broker["Message Broker (Redis Streams / RabbitMQ / Kafka / GCP PubSub)"]
        PUB --> T1["Topic: pos.sale.completed"]
        PUB --> T2["Topic: inventory.stock.changed"]
        PUB --> T3["Topic: cash.session.closed"]
    end

    subgraph Consumers["Suscriptores Idempotentes (processed_events)"]
        T1 --> C1["SII / Facturacion DTE"]
        T1 --> C2["Reporteria y Margenes"]
        T2 --> C3["WebSocket Realtime a Pantallas"]
        T3 --> C4["Conciliacion y Auditoria"]
    end

    C1 -->|"Falla tras 3 reintentos (Backoff)"| DLQ["Topic: dlq.pos.sale.completed"]
    C2 -->|"Falla tras 3 reintentos"| DLQ
    DLQ --> MON["Panel de Reproceso y Alertas"]
```

#### Cómo garantiza idempotencia y detección de errores de punta a punta:
1. **Atomicidad garantizada (Zero Lost Events)**: El evento (`event_id` UUID, `topic`, `payload`, `status='PENDING'`) se inserta en `outbox_events` **en la misma transacción SQL** que la venta. Si la venta hace rollback, el evento jamás se publica; si hace commit, el evento se publicará sí o sí.
2. **Idempotencia en Consumidores (`processed_events`)**: Como los sistemas Pub/Sub entregan *at-least-once* (un evento puede llegar duplicado), cada consumidor verifica e inserta `(consumer_name, event_id)` con restricción `UNIQUE` antes de aplicar su lógica (ej. emitir DTE o sumar a reportes). Así se logra procesamiento **effectively-once**.
3. **Reintentos + DLQ (Dead Letter Queue)**: Si falla un suscriptor externo (ej. caída del SII), el mensaje pasa por reintentos con **backoff exponencial** (`30s → 2m → 10m`). Si sigue fallando, cae a la **DLQ (`dlq.<topic>`)** guardando `payload`, `error_message`, `stack_trace` y `retry_count`, disparando una alerta y permitiendo **reprocesar en 1 clic** cuando el servicio externo vuelva, **sin detener jamás la caja**.
4. **Sincronización en vivo entre múltiples pantallas**: El consumidor `realtime-ws-consumer` suscrito a `inventory.stock.changed` y `cash.session.updated` emite por **WebSockets (`Socket.IO`)** el delta de stock a todas las cajas y bodegas conectadas en tiempo real.
5. **Stack gradual**: En desarrollo local y primeras sucursales, **Redis Streams** (ya tienes `redis:7-alpine` en tu Docker!) o **BullMQ / RabbitMQ** implementa tópicos, consumer groups, backoff y DLQ con costo cero; gracias a la Arquitectura Hexagonal, cuando escales a cientos de sucursales solo cambias el adaptador hacia **Kafka** o **Google Cloud Pub/Sub**.

> [!TIP]
> También conviene agregar **Control de Concurrencia Optimista (`version` integer)** en tablas editables como `products` y `cash_sessions` para evitar que dos administradores pisen el cambio de precio del otro sin darse cuenta (*Lost Update*).

---

## 2. Usabilidad: Enfoque Barcode-First (Código de Barras) en lugar de QR

Tienes toda la razón: **generar QR para productos comerciales es retrabajo innecesario**, ya que casi todo producto de minimarket/supermercado viene con **código de barras de fábrica (EAN-13, EAN-8, UPC-A, Code128)**.

### Ajustes recomendados en Kora POS
- **UX 100% enfocada a Código de Barras**:
  - Reemplazar etiquetas y botones *"Escanear QR"* por **"Escanear Código de Barras"** (manteniendo compatibilidad interna si alguien usa un código interno, pero sin obligar a crear QR).
  - Priorizar lectura de **EAN-13 / EAN-8 / UPC-A / Code128** tanto con **pistola láser USB/Bluetooth** (modo teclado HID, 0 configuración) como con cámara móvil.
- **Productos sin código de barras (Pan, Frutas, Verduras a granel)**:
  - Usar **códigos cortos PLU** (ej. `101` Pan Hallulla, `102` Palta Hass) y **decodificador GS1 de etiquetas de balanza** (códigos EAN-13 con prefijo `20–29` que traen embebido el código del producto + peso/precio directamente desde una balanza física).
- **Alta ultrarrápida al pistolear un código nuevo**:
  - En el futuro, al pistolear un EAN-13 no registrado en Bodega, el BFF puede consultar opcionalmente una base pública (ej. *Open Food Facts* o catálogo maestro) para **pre-llenar nombre, marca y foto automáticamente**.

---

## 3. "Sencillo por fuera, Complejo por dentro" (Bodega + Reportería + Facturación)

El principio rector que planteas es exactamente el secreto de productos como **Apple** y **Square**:

| Capa Visible (Usuario Principiante) | Motor Interno (Complejidad Oculta en el BFF) |
| :--- | :--- |
| **3 acciones simples**: *Cobrar*, *Ingresar Mercadería*, *Reponer Sala* | **Kardex de doble partida inmutable**, bloqueo `FOR UPDATE`, auditoría forense y **Outbox EDA** |
| **Sin jerga técnica**: *Productos*, *Por agotarse*, *Pack ×6* | **Costo Promedio Ponderado (PMP)** / registro de costo histórico para calcular **margen bruto real** por venta |
| **Un clic en Cobrar** | Separación exacta de **Neto / IVA**, snapshots tributarios, y publicación de evento para **Boleta/Factura Electrónica (DTE SII)** |
| **Resumen claro del día** | Proyecciones analíticas (ventas por hora, top productos, quiebres de stock, utilidad estimada, cuadratura por cajero) |

### Próximo nivel de simplicidad en Bodega para principiantes
- Incorporar una pantalla de **"Inicio Simple / Tarjetas Guiadas"** para el rol `WAREHOUSE_OPERATOR` (Bodeguero): 3 tarjetas gigantes con iconos claros (*"Llegó pedido del proveedor"*, *"Pasar productos a la sala"*, *"Revisar qué falta por comprar"*), escondiendo la tabla completa detrás de *"Ver todo el inventario"*.

---

## 4. Auditoría del Frontend: ¿Qué librerías estamos usando hoy?

Con total transparencia respecto a [apps/app/package.json](../apps/app/package.json):

- **Qué usamos actualmente**:
  - **Core Multiplataforma**: `expo` (~52), `react-native` (0.76), `react-native-web` (un solo código para Web, iOS y Android).
  - **Iconos y Hardware**: `@expo/vector-icons` (`Ionicons`), `expo-camera`, `expo-secure-store`.
  - **Diseño / UI**: **No estamos usando una librería pesada de UI externa** (ni Material UI, ni Ant Design, ni NativeBase). Construimos un **Design System propio liviano estilo Apple HIG** basado en Design Tokens ([tokens.ts](../apps/app/src/shared/theme/tokens.ts), [ThemeProvider.tsx](../apps/app/src/shared/theme/ThemeProvider.tsx) y [AppleComponents.tsx](../apps/app/src/shared/ui/AppleComponents.tsx)) usando `StyleSheet` nativo.
- **Por qué fue una buena decisión inicial y qué librerías conviene sumar ahora**:
  - *Ventaja actual*: Cero conflictos de compilación Web/iOS/Android, bundle liviano y control absoluto del estilo Apple + Dynamic Type.
  - *Librerías que SÍ agregarían valor real en la siguiente fase*:
    1. **`@tanstack/react-query`**: Caché inteligente, reintentos automáticos, invalidación limpia y sincronización con WebSockets (evita `useState`/`useEffect` manuales en cada pantalla).
    2. **`socket.io-client`**: Actualización instantánea de stock y estado de caja entre múltiples pantallas.
    3. **`react-native-reanimated`**: Micro-animaciones suaves a 60fps (transiciones tipo iOS en modales, confirmaciones de pago y escaneo).
    4. **`lucide-react-native`** *(opcional)*: Iconografía aún más refinada y moderna que Ionicons (estilo Linear/Vercel/Apple moderno).
    5. **Librería de gráficos (`victory-native` o `recharts` en web)**: Cuando construyamos el módulo de Reportería y Finanzas.

---

## 5. Compatibilidad con un Sistema de Caja Real y Cuadraturas Post-Venta

### Qué ya soporta Kora POS hoy
- Apertura de turno (`opening_amount`) con contador de billetes.
- Registro por medio de pago (`CASH`, `DEBIT_CARD`, `CREDIT_CARD`, `TRANSFER`).
- Cierre de caja con arqueo (`expected_amount`, `counted_amount`, `difference_amount`), Reporte Z e historial de turnos.
- Anulación de boleta con PIN de supervisor y reversa automática de stock.

### Qué falta para ser 100% compatible con operación de caja real (Brechas clave)
1. **Movimientos de Efectivo de Gaveta (`cash_drawer_movements`)**:
   - En todo negocio real, durante el turno ocurren **retiros de efectivo / sangrías** (por seguridad cuando hay mucho billete), **pagos menores a proveedores en efectivo** (ej. pagar el pan del día) y **aportes de sencillo**.
   - Sin esta tabla, el efectivo esperado en el arqueo final no cuadra. Con ella:
     $$\text{Efectivo Esperado} = \text{Fondo Inicial} + \text{Ventas Efectivo} + \text{Aportes} - \text{Retiros/Gastos}$$
2. **Pago Mixto / Dividido en la UI**:
   - Nuestra base de datos (`sale_payments`) **ya soporta múltiples pagos por venta**, pero la interfaz actual cobra con un solo medio. Agregar *"Dividir pago"* (ej. `$3.000` efectivo + `$4.500` débito) es clave en minimarkets.
3. **Cuadratura Post-Venta de Tarjetas y Transferencias**:
   - Al cerrar turno, además de contar efectivo, registrar el **monto del cierre de lote del terminal bancario (Transbank/Getnet/SumUp)** para contrastarlo automáticamente contra `cardSalesTotal` y detectar vouchers faltantes o cobros duplicados.
4. **Devoluciones Parciales y Notas de Crédito**:
   - Hoy anulamos la boleta completa; en retail real se necesita devolver 1 producto de una boleta de 8 ítems manteniendo trazabilidad tributaria (Nota de Crédito / `sale_returns`).
5. **Integración Física (Hardware de Caja)**:
   - Impresión térmica 80mm/58mm (formato boleta + pulso ESC/POS para abrir la gaveta de dinero al cobrar efectivo) y lectura directa de códigos de balanza.

---

## 6. Escalabilidad de PostgreSQL y Moldeabilidad de la Arquitectura

### Evaluación honesta de nuestra Base de Datos (PostgreSQL 3NF)
- **Puntos muy sólidos**:
  - **3ra Forma Normal estricta**: Cero redundancia peligrosa, claves foráneas con `ON DELETE RESTRICT`, `CHECK` constraints, `NUMERIC(12,2)` para dinero y `NUMERIC(12,3)` para pesos.
  - **Preparada para crecer**: Claves primarias `UUID` (esenciales para replicación y sync offline), soporte `multi-branch` (`branches`, `warehouses`, `cash_registers`, `user_roles.branch_id`) y ledger inmutable (`inventory_movements`).
- **Mejoras estructurales necesarias para escalar a nivel SaaS / Cadena**:
  1. **Multi-Tenancy real (`organizations` / `tenant_id` + PostgreSQL RLS)**: Si Kora POS atenderá a distintos negocios (clientes independientes), agregar `organization_id` con **Row-Level Security (RLS)** garantiza aislamiento total de datos a nivel de motor SQL.
  2. **Migraciones versionadas formales**: Pasar de scripts iniciales (`db-init/*.sql`) a un sistema de migraciones versionadas (**Drizzle Kit** o **Prisma Migrate** o **node-pg-migrate**) para evolucionar el esquema en producción sin riesgo ni pérdida de datos.
  3. **Particionamiento e Índices de Reportería**: Cuando `sales`, `inventory_movements`, `audit_logs` y `outbox_events` superen millones de filas, aplicar `PARTITION BY RANGE (created_at)` por mes y **vistas materializadas** (o réplica de lectura) para reportería pesada sin tocar el rendimiento de caja.

### Evaluación honesta de nuestra Arquitectura Hexagonal (Moldeabilidad)
- Hoy el módulo **`auth`** implementa el patrón Hexagonal completo (`domain/ports` + `application/use-cases` + `infrastructure/pg-repository`), mientras que **`pos`**, **`inventory`**, **`catalog`** y **`rbac`** aún tienen SQL dentro de sus `*.service.ts` para acelerar el MVP.
- **Para que sea 100% adaptable y moldeable** (enchufar SII, cambiar proveedor de Pub/Sub, agregar facturación, migrar un módulo a microservicio), debemos completar la estandarización hexagonal en los módulos core:
  - **`domain/`**: Entidades puras, Value Objects (`Money`, `Barcode`, `Weight`), Reglas de negocio y Eventos de Dominio.
  - **`application/`**: Casos de uso + Puertos (`PosRepositoryPort`, `InventoryRepositoryPort`, `EventBusPort`, `BillingProviderPort`).
  - **`infrastructure/`**: Adaptadores intercambiables (PostgreSQL, Redis Streams/PubSub, OpenFactura/SII, ESC/POS Printer, WebSocket Gateway).

---

## Hoja de Ruta Propuesta (Priorizada)

| Fase | Foco Principal | Impacto Inmediato |
| :--- | :--- | :--- |
| **Fase A (Usabilidad Real)** | Cambiar foco de **QR → Código de Barras (EAN-13)** + decodificador de etiquetas de balanza + vista ultra-simple de inicio en Bodega | Cero retrabajo en tienda y adopción inmediata por usuarios sin experiencia |
| **Fase B (Caja Completa)** | **Movimientos de gaveta** (retiros/sencillo), **Pago Mixto** en UI, **Cuadratura de cierre de lote tarjetas** y **Devoluciones parciales** | Compatibilidad 100% con operación y cuadratura diaria real de un minimarket |
| **Fase C (Concurrencia & EDA)** | **Transactional Outbox** + **Redis Streams Pub/Sub** (tópicos + `processed_events` + **DLQ** + panel de reproceso) + **WebSockets** en tiempo real entre pantallas | Cero desincronización multi-pantalla y base sólida para facturación/reportería |
| **Fase D (Motor Interno & Escala)** | Completar **Hexagonal (Ports & Adapters)** en todos los módulos + **Migraciones versionadas** + **Dashboard de Reportería/Márgenes** + puerto de **Facturación SII (DTE)** | Sistema realmente moldeable, escalable a multi-tenant y listo para crecer a SaaS |
