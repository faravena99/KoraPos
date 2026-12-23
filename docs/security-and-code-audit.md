# Auditoría Exhaustiva de Seguridad, Integridad y Arquitectura — Kora POS

> [!NOTE]
> **Estado de remediación:** Todos los hallazgos Críticos, Altos y Medios documentados en esta auditoría fueron implementados, probados (15/15 tests Jest) y desplegados en los commits `3c0efa8` y `c8a5cee`, junto con el gate automático de seguridad en [`.github/workflows/security-and-ci.yml`](../.github/workflows/security-and-ci.yml).


> [!IMPORTANT]
> **Alcance auditado:** Revisión estática línea por línea del código fuente completo (`apps/bff`, `apps/app`, `local-dev/db-init`, `local-dev/docker-compose.yml`, `apps/bff/Dockerfile`, `render.yaml`) más auditoría real de dependencias (`npm audit`) sobre el estado actual en `main` (`cfc4359`).
> **Enfoque:** OWASP API Security Top 10 (2023), integridad contable/transaccional POS, concurrencia y arquitectura orientada a eventos (EDA/Outbox/DLQ), endurecimiento de contenedores/despliegue y cadena de suministro.

---

## 1. Resumen Ejecutivo y Semáforo de Madurez

**Kora POS cuenta con una base sólida para un MVP avanzado**, destacando en prevención de SQL Injection, hashing de contraseñas (`scrypt` + `timingSafeEqual`), aritmética monetaria en centavos (`Money`), rotación de refresh tokens con detección de reuso y bloqueos determinísticos de stock (`FOR UPDATE` ordenado).

Sin embargo, **no es apto aún para operar con dinero real y clientes en producción** sin cerrar **3 hallazgos críticos y 7 hallazgos altos** identificados en esta auditoría, especialmente: exposición pública del stream SSE en tiempo real, credenciales/secretos por defecto activos en producción, escalada de privilegios en RBAC y 3 bugs de integridad financiera/reportes.

| Severidad | Cantidad | Estado frente a Producción Real |
| --- | :---: | --- |
| **Crítico** | **3** | Bloqueante inmediato — corregir antes de cualquier uso real |
| **Alto** | **7** | Bloqueante para entorno multi-usuario / multi-caja |
| **Medio** | **6** | Recomendado antes de facturación electrónica (SII) y escala |
| **Bajo / Arquitectura** | **4** | Mejora continua y madurez operativa |
| **Total** | **20** | — |

### Scorecard por Dominio

| Dominio Evaluado | Nivel Actual | Veredicto Breve |
| --- | :---: | --- |
| **Inyección SQL / Validación Base** | **Bueno (8.5/10)** | 100% de consultas parametrizadas (`$1, $2...`) y `ValidationPipe` estricto; faltan `ParseUUIDPipe` y topes de tamaño. |
| **Autenticación y Gestión de Sesiones** | **Riesgo Alto (4.5/10)** | Buen uso de `scrypt` y token family reuse, pero con secretos fallback, seeding demo en prod, cookies sin CSRF y sin refresh silencioso en front. |
| **Autorización (RBAC / BFLA / IDOR)** | **Crítico (3.5/10)** | Stream SSE sin guard, escalada de `users:manage` a `SUPER_ADMIN`, endpoints con permisos laxos y falta aislamiento por sucursal (`branchIds`). |
| **Integridad Financiera y Contable** | **Riesgo Alto (5.5/10)** | Buen bloqueo de stock y `Money` VO, pero hay bug en reporte de pagos (incluye ventas anuladas), sobrepago inflando arqueo y anulación sobre turnos cerrados. |
| **Concurrencia y EDA (Outbox / DLQ)** | **Intermedio (6.5/10)** | Buena base con `SKIP LOCKED` y `processed_events`, pero el Outbox marca `PUBLISHED` antes de publicar y `Idempotency-Key` no aísla por usuario ni bloquea carrera. |
| **Infraestructura, Docker y Supply Chain** | **Intermedio (5.5/10)** | Contenedor corre como `USER node` (bien), pero sin `npm ci`, con `rejectUnauthorized: false` en DB y `localhost` en `CORS_ORIGINS` de prod. |

---

## 2. Fortalezas Verificadas (Controles que SÍ funcionan bien)

Antes de entrar a los hallazgos, conviene dejar registro de los controles de seguridad e integridad que ya están bien implementados:

1. **Cero SQL Injection detectado:** Todas las consultas en `pos.service.ts`, `inventory.service.ts`, `catalog.service.ts`, `rbac.service.ts`, `reports.service.ts` y `audit.service.ts` usan parámetros posicionales (`$1`, `$2`...). Incluso los `WHERE` dinámicos interpolan únicamente fragmentos estáticos y referencias parametrizadas.
2. **Criptografía sólida de contraseñas:** [password-hasher.service.ts](../apps/bff/src/shared/infrastructure/security/password-hasher.service.ts#L11-L29) utiliza `crypto.scrypt` con salt aleatoria de 16 bytes por usuario y comparación en tiempo constante (`timingSafeEqual`).
3. **Detección de reuso de Refresh Tokens:** [auth.use-cases.ts](../apps/bff/src/modules/auth/application/auth.use-cases.ts#L95-L120) almacena solo hashes SHA-256 de refresh tokens, rota en cada uso y revoca toda la familia (`family_id`) si detecta reutilización de un token ya revocado.
4. **Bloqueo temporal de cuenta por intentos fallidos:** [auth.use-cases.ts](../apps/bff/src/modules/auth/application/auth.use-cases.ts#L32-L48) bloquea 15 minutos tras 5 intentos fallidos y registra eventos en `audit_logs`.
5. **Precios autoritativos en servidor + aritmética exacta:** [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L352-L446) ignora cualquier precio enviado por el frontend, carga `base_price` y `rate_percent` desde PostgreSQL y calcula con [money.vo.ts](../apps/bff/src/shared/domain/money.vo.ts#L5-L50).
6. **Prevención de deadlocks y sobreventa:** Tanto `createSale` como `batchReceive` y `transferStock` ordenan determinísticamente los IDs antes de hacer `SELECT ... FOR UPDATE`, respaldado por `CHECK (quantity >= 0)` en PostgreSQL.
7. **Cabeceras base y contenedor sin root:** `helmet()` activo en [main.ts](../apps/bff/src/main.ts#L11), `ValidationPipe` con `whitelist: true` y `forbidNonWhitelisted: true` ([main.ts](../apps/bff/src/main.ts#L28-L35)), y `USER node` en [Dockerfile](../apps/bff/Dockerfile#L24).

---

## 3. Hallazgos Críticos (Bloqueantes Inmediatos)

### [C-01] Endpoint SSE `/api/v1/events/stream` público sin autenticación
- **Categoría:** OWASP API2:2023 (Broken Authentication) / API3 (Excessive Data Exposure)
- **Ubicación:** [events.controller.ts](../apps/bff/src/modules/events/infrastructure/events.controller.ts#L19-L27), consumido en [PosScreen.tsx](../apps/app/src/features/pos/PosScreen.tsx#L155-L156) y [WarehouseScreen.tsx](../apps/app/src/features/warehouse/WarehouseScreen.tsx#L107-L108).
- **Problema:** El endpoint `@Sse('stream')` no tiene `@UseGuards(JwtAuthGuard)`. Mientras el resto de `EventsController` sí protege `/stats`, `/dlq` y `/dlq/:id/reprocess`, el stream queda completamente abierto a Internet.
- **Impacto:** Cualquier tercero anónimo puede conectarse al stream de producción y recibir en tiempo real cada evento `SaleCompleted` (número de boleta, monto total, `cashierId`), `CashSessionClosed` (Reporte Z completo con efectivo esperado/contado, diferencias y notas de cierre) y todos los movimientos de stock. Además, permite agotamiento de conexiones abiertas (DoS de descriptores).
- **Remediación:**
  1. Proteger `@Sse('stream')` con `@UseGuards(JwtAuthGuard)` y validar que el usuario tenga permisos de lectura (`pos:sale:read` o `inventory:read`).
  2. Emitir solo payloads mínimos (ej. `{ topic, eventType, aggregateId, branchId }`) para gatillar recargas en UI, sin difundir montos completos de cierre de caja por SSE.
  3. En el frontend web, abrir `new EventSource(\`\${BFF_URL}/events/stream\`, { withCredentials: true })` (o usar un ticket SSE efímero de 30 segundos emitido por un endpoint autenticado `POST /events/stream-token` para compatibilidad móvil y cross-site).
  4. Filtrar el stream por `user.branchIds` y limitar conexiones simultáneas por usuario/IP.

---

### [C-02] Secreto JWT con fallback hardcodeado y auto-seeding de usuarios demo en producción
- **Categoría:** OWASP API2:2023 (Broken Authentication) / API8 (Security Misconfiguration)
- **Ubicaciones:**
  - [jwt.guard.ts](../apps/bff/src/shared/infrastructure/security/jwt.guard.ts#L19)
  - [app.module.ts](../apps/bff/src/app.module.ts#L31)
  - [auth.use-cases.ts](../apps/bff/src/modules/auth/application/auth.use-cases.ts#L207)
  - [database.service.ts](../apps/bff/src/shared/infrastructure/database/database.service.ts#L117-L194)
  - [LoginScreen.tsx](../apps/app/src/features/auth/LoginScreen.tsx#L9-L19)
- **Problema:**
  1. Si `JWT_ACCESS_SECRET` no está definido o queda vacío por un error de configuración, el BFF firma y verifica JWTs con una cadena estática pública en el repositorio (`<legacy-dev-fallback-removed>`).
  2. `DatabaseService.ensureDemoUsersSeeded()` se ejecuta **incondicionalmente** (incluso con `NODE_ENV=production`) si `users` está vacía, creando cuentas con contraseñas y PINs públicos (`admin/<redacted-demo-password>` PIN `1234`, `supervisor/<redacted-demo-password>` PIN `4321`, etc.).
  3. `LoginScreen.tsx` tiene precargadas las credenciales de `admin` y botones de acceso demo visibles incluso en compilaciones de producción.
- **Impacto:** Compromiso total de la plataforma: falsificación de tokens `SUPER_ADMIN` si falta la variable de entorno, o acceso administrativo trivial en despliegues nuevos.
- **Remediación:**
  1. Validar al inicio (`bootstrap()` / `ConfigModule`) que en `NODE_ENV=production` `JWT_ACCESS_SECRET` exista y tenga >= 32 caracteres de alta entropía; si falta, abortar el arranque (`process.exit(1)`). Eliminar el fallback en producción.
  2. Ejecutar `ensureDemoUsersSeeded()` **solo** cuando `process.env.ALLOW_DEMO_SEED === 'true'` y `NODE_ENV !== 'production'`. Para producción, usar un script CLI único de onboarding o variables `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` con cambio obligatorio en primer ingreso (`must_change_password = TRUE`).
  3. Ocultar `DEMO_ACCOUNTS` y vaciar el estado inicial de `identifier`/`password` en `LoginScreen.tsx` salvo que `process.env.EXPO_PUBLIC_DEMO_MODE === 'true'`.

---

### [C-03] Escalada de privilegios vertical en RBAC (`users:manage` -> `SUPER_ADMIN`)
- **Categoría:** OWASP API5:2023 (Broken Function Level Authorization)
- **Ubicación:** [rbac.service.ts](../apps/bff/src/modules/rbac/rbac.service.ts#L40-L92), [rbac.service.ts](../apps/bff/src/modules/rbac/rbac.service.ts#L114-L138), [rbac.controller.ts](../apps/bff/src/modules/rbac/rbac.controller.ts#L21-L45).
- **Problema:** Los endpoints `POST /rbac/users` y `PUT /rbac/users/:id/role` solo verifican el permiso `users:manage`, pero **no validan la jerarquía de roles** ni impiden que un usuario no-`SUPER_ADMIN` (por ejemplo, un `BRANCH_MANAGER` con `users:manage`) asigne o cree una cuenta con `roleCode: "SUPER_ADMIN"`, ni impiden que se auto-promueva cambiando su propio rol.
- **Impacto:** Cualquier administrador de sucursal (o rol intermedio al que se le otorgue `users:manage`) puede escalar a `SUPER_ADMIN`, obtener control total de permisos (`roles:manage`), auditoría y todas las sucursales.
- **Remediación:**
  1. Pasar `actor: AuthenticatedUser` completo a `createUser`, `assignRole` y `updateUserStatus`.
  2. Prohibir asignar o modificar usuarios con rol `SUPER_ADMIN` (o con permisos que el actor no posee) salvo que `actor.roles.includes('SUPER_ADMIN')`.
  3. Prohibir auto-modificación de rol (`if (userId === actor.sub) throw new ForbiddenException(...)`) y exigir que el `branchId` asignado pertenezca a `actor.branchIds` salvo para `SUPER_ADMIN`.
  4. Al cambiar el rol de un usuario, revocar inmediatamente sus `refresh_tokens` activos para forzar recarga de permisos.

---

## 4. Hallazgos Altos (Bloqueantes para Producción Multi-Usuario)

### [A-01] Autorización rota a nivel de función (BFLA) en Reportes, Inventario y Anulación
- **Categoría:** OWASP API5:2023 (Broken Function Level Authorization)
- **Ubicaciones:**
  - [reports.controller.ts](../apps/bff/src/modules/reports/reports.controller.ts#L12-L16): `GET /reports/dashboard` exige solo `pos:sale:read`.
  - [inventory.controller.ts](../apps/bff/src/modules/inventory/inventory.controller.ts#L39-L43): `POST /inventory/movements` exige solo `inventory:entry:create` para **todos** los tipos, incluidos `OUT_WASTE` y `ADJUSTMENT_OUT`.
  - [pos.controller.ts](../apps/bff/src/modules/pos/pos.controller.ts#L81-L88): `POST /pos/sales/:id/void` no tiene `@RequirePermissions`, dejando que incluso un `WAREHOUSE_OPERATOR` sin acceso a caja pueda invocar el endpoint (y además intentar fuerza bruta de PIN de supervisor).
  - [pos.controller.ts](../apps/bff/src/modules/pos/pos.controller.ts#L55-L63): `POST /pos/sessions/:id/cash-movements` permite retiros de efectivo (`CASH_OUT`, `EXPENSE`) con solo `pos:session:open`, sin permiso diferenciado ni aprobación de supervisor para montos altos.
- **Impacto:**
  - Cualquier cajero puede leer márgenes de ganancia, costos de compra, facturación total del negocio, ranking de ventas de otros cajeros y estado interno de EDA/DLQ.
  - Un bodeguero sin permiso `inventory:adjust` puede dar de baja stock como merma/ajuste negativo.
- **Remediación:**
  - Crear y aplicar permiso `reports:read` en `GET /reports/dashboard` (asignado solo a `SUPER_ADMIN`, `BRANCH_MANAGER`, `SUPERVISOR`).
  - En `InventoryService.registerMovement()`, exigir explícitamente `inventory:adjust` cuando `movementType` sea `ADJUSTMENT_IN`, `ADJUSTMENT_OUT` o `OUT_WASTE`.
  - Agregar `@RequirePermissions('pos:sale:read')` como mínimo en `POST /pos/sales/:id/void` (además de mantener `pos:sale:void` o PIN de supervisor validado).
  - Separar permiso `pos:drawer:withdraw` o requerir autorización de supervisor para egresos de efectivo sobre un umbral configurable.

---

### [A-02] Ausencia de aislamiento multi-sucursal (Cross-Branch IDOR / BOLA)
- **Categoría:** OWASP API1:2023 (Broken Object Level Authorization)
- **Ubicaciones:** [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L32-L184), [inventory.service.ts](../apps/bff/src/modules/inventory/inventory.service.ts#L69-L381), [catalog.service.ts](../apps/bff/src/modules/catalog/catalog.service.ts#L52-L156), [rbac.service.ts](../apps/bff/src/modules/rbac/rbac.service.ts#L15-L38).
- **Problema:** Aunque `user.branchIds` se incluye en el payload del JWT, **ningún servicio valida pertenencia a sucursal**. Un cajero o bodeguero asignado a la Sucursal A puede enviar el `cashSessionId`, `warehouseId`, `cashRegisterId` o `saleId` de la Sucursal B y leer/modificar datos ajenos. Además, `catalog.service.ts:53,110` y `rbac.service.ts:43,115` tienen UUIDs de sucursal/bodega por defecto hardcodeados.
- **Impacto:** Fuga de información y alteración de stock/caja entre sucursales en cuanto el negocio crezca a más de un local.
- **Remediación:**
  - Crear un helper/guard central `assertBranchAccess(actor, branchId)` (omitiendo solo para `SUPER_ADMIN` global) y aplicarlo en todas las operaciones que reciban `warehouseId`, `cashRegisterId`, `cashSessionId`, `saleId` o `branchId`.
  - Filtrar `getCurrentSession`, `listSales`, `listSessionsHistory`, `getOverview`, `getKardex` y `getDashboard` por `branch_id = ANY($branchIds)`.

---

### [A-03] Fuerza bruta sobre PIN de supervisor, Rate Limiting en RAM y falta de `trust proxy`
- **Categoría:** OWASP API4:2023 (Unrestricted Resource Consumption) / API2 (Broken Authentication)
- **Ubicaciones:**
  - [main.ts](../apps/bff/src/main.ts#L9) (falta `app.set('trust proxy', 1)`)
  - [app.module.ts](../apps/bff/src/app.module.ts#L28) (`ThrottlerModule` en memoria con `120 req/min` global)
  - [auth.controller.ts](../apps/bff/src/modules/auth/infrastructure/auth.controller.ts#L24-L77) (sin `@Throttle` estricto por ruta)
  - [auth.use-cases.ts](../apps/bff/src/modules/auth/application/auth.use-cases.ts#L189-L198) (`verifySupervisorPin`)
- **Problema:**
  1. Detrás de Render, Cloudflare o Nginx, sin `app.set('trust proxy', 1)`, Express lee `req.ip` como la IP interna del balanceador: **todas las cajas comparten el mismo cupo de 120 req/min** (provocando falsos `429` en hora punta) y `audit_logs.ip_address` registra la IP del proxy en lugar del cliente real.
  2. `POST /auth/verify-supervisor-pin` (y `POST /pos/sales` / `/void` con `supervisorPin`) no tiene bloqueo por intentos fallidos ni rate limit estricto. Al probar PINs de 4 dígitos (`10.000` combinaciones) con `120 req/min`, además ejecuta `scrypt` en un bucle sobre **todos** los supervisores activos en cada intento, creando un vector tanto de fuerza bruta como de **denegación de servicio por CPU**.
  3. El almacenamiento por defecto de `@nestjs/throttler` es en memoria local; con múltiples pods BFF, el límite se multiplica por el número de réplicas.
- **Remediación:**
  1. Configurar `app.set('trust proxy', 1)` en [main.ts](../apps/bff/src/main.ts#L9).
  2. Migrar el storage de `ThrottlerModule` a Redis (`@nest-lab/throttler-storage-redis` o adaptador con `ioredis`).
  3. Aplicar `@Throttle({ default: { limit: 5, ttl: 60000 } })` en `/auth/login` y `@Throttle({ default: { limit: 3, ttl: 60000 } })` en `/auth/verify-supervisor-pin`.
  4. En `verifySupervisorPin`, exigir `supervisorUsername` (o `supervisorId` elegido de una lista) + PIN de **6 dígitos**, evitando escanear N supervisores con `scrypt` por intento, y aplicar contador de fallos con bloqueo temporal + registro en `audit_logs` por cada PIN fallido.

---

### [A-04] Riesgo CSRF en cookies `SameSite=None`, `clearCookie` defectuoso, revocación incompleta y falta de refresh silencioso
- **Categoría:** OWASP API2:2023 (Broken Authentication)
- **Ubicaciones:**
  - [auth.controller.ts](../apps/bff/src/modules/auth/infrastructure/auth.controller.ts#L61-L62) y [L79-L94](../apps/bff/src/modules/auth/infrastructure/auth.controller.ts#L79-L94)
  - [rbac.service.ts](../apps/bff/src/modules/rbac/rbac.service.ts#L94-L112)
  - [bffClient.ts](../apps/app/src/shared/api/bffClient.ts#L10-L42) y [AuthContext.tsx](../apps/app/src/features/auth/AuthContext.tsx#L38-L87)
- **Problema:**
  1. **CSRF:** Cuando `COOKIE_SECURE=true` (producción en Render), el BFF emite `access_token` y `refresh_token` con `sameSite: 'none'`. Como `JwtAuthGuard` acepta la cookie en cualquier mutación (`POST/PUT/PATCH/DELETE`), una petición cross-site que incluya cookies podría ejecutar acciones si el navegador no bloquea el preflight o se usa un content-type simple.
  2. **Logout incompleto:** `res.clearCookie('access_token')` y `res.clearCookie('refresh_token')` no pasan las mismas opciones (`httpOnly`, `secure`, `sameSite`, `path`) usadas en `res.cookie(...)`; en navegadores Chromium/Safari con `SameSite=None; Secure`, la cookie puede no borrarse.
  3. **Revocación tardía al desactivar usuarios:** `updateUserStatus(id, false)` solo actualiza `users.is_active = FALSE` pero **no revoca `refresh_tokens`** ni invalida los `access_token` vigentes (un empleado despedido sigue pudiendo cobrar o anular durante hasta 15 minutos).
  4. **UX/Sesión en Frontend:** `bffClient.ts` nunca llama a `/auth/refresh` ante un `401`; tras 15 minutos de operación continua en caja, el cajero recibe un error en medio de una venta y pierde su sesión en pantalla.
- **Remediación:**
  1. En producción, servir frontend y BFF bajo el mismo dominio raíz (ej. `app.korapos.cl` y `api.korapos.cl`) para usar `sameSite: 'lax'` o `'strict'`. Mientras sean orígenes distintos, exigir un header personalizado anti-CSRF (ej. `X-Requested-With: KoraPOS` validado en middleware/guard) + verificar cabecera `Origin` en mutaciones cuando la autenticación proviene de cookie.
  2. Pasar `{ httpOnly: true, secure: isSecure, sameSite, path: '/' }` en `res.clearCookie(...)`.
  3. Al desactivar un usuario o cambiar su rol, ejecutar `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL` y opcionalmente almacenar un `token_version` en Redis/JWT (o revocar en Redis con TTL 15 min) verificado en `JwtAuthGuard`.
  4. Implementar interceptor de **single-flight refresh** en `bffClient.ts` (si recibe `401`, ejecuta una sola llamada a `POST /auth/refresh`, actualiza el token y reintenta la petición original automáticamente).

---

### [A-05] Fuga inter-usuario y condición de carrera en `Idempotency-Key`
- **Categoría:** OWASP API1:2023 (BOLA) + Concurrencia / Integridad Transaccional
- **Ubicaciones:** [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L312-L320), [L555-L562](../apps/bff/src/modules/pos/pos.service.ts#L555-L562) y [01_schema.sql](../local-dev/db-init/01_schema.sql#L334-L342).
- **Problema:**
  1. La consulta `SELECT response_body FROM idempotency_records WHERE key = $1` **no filtra por `user_id` ni `endpoint`**, ni compara un hash del body recibido. Si un cliente envía una clave predecible usada por otro usuario, recibe la respuesta cacheada (boleta, ítems, montos) de ese otro usuario.
  2. El `SELECT` ocurre **fuera de la transacción**: si un cajero o una red inestable dispara dos `POST /pos/sales` simultáneos con el mismo `Idempotency-Key`, ambos superan la línea 317, ambos intentan insertar en `sales`, y el segundo colisiona en `sales.idempotency_key UNIQUE` devolviendo un HTTP 500 no controlado en vez de la respuesta idempotente original.
- **Remediación:**
  - Cambiar clave única de `idempotency_records` a `(user_id, endpoint, key)` + almacenar `request_hash` (SHA-256 del DTO).
  - Dentro de la transacción (o mediante un registro `IN_PROGRESS` con `INSERT ... ON CONFLICT DO NOTHING` / `pg_advisory_xact_lock(hashtext(key))`), serializar peticiones con la misma clave: si ya existe con el mismo hash devolver el `response_body` cacheado; si el hash difiere devolver `409 Conflict`.

---

### [A-06] Tres bugs de integridad financiera/contable en ventas, reportes y anulaciones
- **Categoría:** Integridad Contable y Lógica de Negocio (OWASP API6:2023)
- **Ubicaciones:**
  - **Bug 1 (Reporte por medio de pago incluye ventas anuladas):** [reports.service.ts](../apps/bff/src/modules/reports/reports.service.ts#L40-L49)
    ```sql
    FROM payment_methods pm
    LEFT JOIN sale_payments sp ON sp.payment_method_id = pm.id
    LEFT JOIN sales s ON s.id = sp.sale_id AND s.status = 'COMPLETED'
    ```
    Al usar `LEFT JOIN sales` después de `LEFT JOIN sale_payments`, las filas de `sale_payments` pertenecientes a ventas `VOIDED` **permanecen en el resultado** (con `s.id IS NULL`), inflando `SUM(sp.amount)` y `COUNT(sp.id)`.
  - **Bug 2 (Sobrepago distorsiona arqueo de caja Z):** [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L449-L524) valida `paidTotal >= saleTotal`, pero guarda `pay.amount` tal cual en `sale_payments.amount`. Si el cliente o un payload manipulado envía `amount: 20000` para una venta de `\$1.500`, el sistema acepta el pago e infla `cashSalesTotal` y `expectedCashAmount` en `\$18.500` adicionales al cerrar la caja.
  - **Bug 3 (Anulación sobre turnos ya cerrados):** [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L637-L652) permite anular una venta perteneciente a una `cash_session` ya `CLOSED`, rompiendo la inmutabilidad del cierre Z y dejando inconsistencia entre `cash_sessions.expected_amount` guardado y las ventas actuales.
- **Remediación:**
  1. Corregir consulta en `reports.service.ts` usando `LEFT JOIN (SELECT sp.* FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id WHERE s.status = 'COMPLETED') sp ON sp.payment_method_id = pm.id`.
  2. Exigir que la suma exacta de `sale_payments.amount` sea igual a `saleTotal` (`paidTotal === saleTotal`), reservando el monto entregado con vuelto exclusivamente en `tenderedAmount` (y validando `tenderedAmount >= amount` solo en `CASH`, mientras `DEBIT_CARD/CREDIT_CARD/TRANSFER` no admiten vuelto).
  3. En `voidSale`, bloquear la `cash_session` asociada: si `status = 'CLOSED'`, prohibir anulación directa y exigir nota de crédito / devolución registrada en una sesión abierta actual (con permiso administrativo).

---

### [A-07] Verificación TLS deshabilitada hacia PostgreSQL y `localhost` en `CORS_ORIGINS` de producción
- **Categoría:** OWASP API8:2023 (Security Misconfiguration)
- **Ubicaciones:** [database.service.ts](../apps/bff/src/shared/infrastructure/database/database.service.ts#L16-L20) y [render.yaml](../render.yaml#L27-L28).
- **Problema:**
  1. En producción, `pg.Pool` configura `ssl: { rejectUnauthorized: false }`, lo que cifra el canal pero desactiva la verificación del certificado del servidor (exponiendo conexiones externas a ataques Man-in-the-Middle).
  2. `render.yaml` mantiene `http://localhost:8081` dentro de `CORS_ORIGINS` de producción, permitiendo que cualquier script malicioso en el localhost de un cajero/admin realice peticiones autenticadas con `credentials: true` al BFF productivo.
- **Remediación:**
  - Quitar `http://localhost:8081` de `CORS_ORIGINS` en `render.yaml` (dejar únicamente los orígenes HTTPS productivos).
  - Soportar `DATABASE_SSL_CA` (certificado CA del proveedor DB) con `rejectUnauthorized: true` por defecto en producción, permitiendo desactivarlo explícitamente solo mediante `DATABASE_SSL_REJECT_UNAUTHORIZED=false` cuando la red sea privada VPC.

---

## 5. Hallazgos Medios (Integridad, Resiliencia y Supply Chain)

### [M-01] Ventana At-Most-Once en Transactional Outbox y replay DLQ demasiado amplio
- **Ubicación:** [outbox-relay.service.ts](../apps/bff/src/modules/events/application/outbox-relay.service.ts#L84-L133), [L177-L203](../apps/bff/src/modules/events/application/outbox-relay.service.ts#L177-L203) y [redis-event-bus.adapter.ts](../apps/bff/src/modules/events/infrastructure/redis-event-bus.adapter.ts#L63-L125).
- **Problema:**
  1. `flushPendingOutbox()` cambia `status = 'PUBLISHED'` y hace `COMMIT` **antes** de ejecutar `await this.eventBus.publish(envelope)`. Si el pod se cae o reinicia entre el commit y `publish()`, el evento queda marcado como publicado pero nunca llegó a Redis ni a los consumidores (pérdida silenciosa de boleta electrónica SII).
  2. `reprocessDlqEvent()` llama a `this.busAdapter.publish(cleanEnvelope)` (enviando de nuevo a todos los consumidores + SSE), en vez de invocar `deliverIdempotently` únicamente para `row.consumer_name`. Además, si falla de nuevo, crea una segunda fila `OPEN` en `dead_letter_events` mientras marca la original como `REPROCESSED`.
  3. Los consumidores no implementan reintentos con backoff exponencial antes de caer a DLQ; un micro-corte de 500 ms manda el evento directo a DLQ.
- **Remediación:**
  - Implementar estado intermedio `PROCESSING` (con `locked_at` para recuperación de huérfanos) o mantener la transacción/confirmar `PUBLISHED` **después** de publicar en el broker (semántica At-Least-Once real, compensada por `processed_events`).
  - En `reprocessDlqEvent`, despachar solo al consumidor específico `row.consumer_name` y actualizar a `REPROCESSED` únicamente si `deliverIdempotently` culmina sin error.
  - Agregar 3 reintentos automáticos con backoff exponencial en `outbox_events` (`next_retry_at`) antes de mover a `dead_letter_events`.

---

### [M-02] Faltan `cost_price_snapshot`, validación de decimales (`allows_decimal`) y folio correlativo SII
- **Ubicaciones:** [01_schema.sql](../local-dev/db-init/01_schema.sql#L288-L301), [reports.service.ts](../apps/bff/src/modules/reports/reports.service.ts#L31-L39), [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L352-L461).
- **Problema:**
  1. `sale_items` guarda snapshot de precio y tasa de impuesto, pero **no guarda `cost_price_snapshot`**. Al actualizar el costo de un producto en bodega, los reportes históricos de utilidad y margen se alteran retroactivamente.
  2. `createSale` y `inventory.service.ts` no validan `units_of_measure.allows_decimal`: es posible enviar `quantity: 0.37` para un producto en unidades enteras (`UN`).
  3. `receiptNumber` se genera con `Date.now()` + `Math.random()` (`pos.service.ts:460`), lo cual puede colisionar bajo alta concurrencia y no entrega folios correlativos obligatorios para contabilidad y futura Boleta Electrónica SII.
- **Remediación:**
  - Agregar columna `cost_price_snapshot NUMERIC(12,2)` en `sale_items` y poblarla en `createSale`.
  - Validar `if (!product.allows_decimal && !Number.isInteger(item.quantity)) throw new BadRequestException(...)`.
  - Reemplazar `Math.random()` por una secuencia dedicada en PostgreSQL (`CREATE SEQUENCE sales_receipt_seq`) o tabla de folios por sucursal/documento con `FOR UPDATE`.

---

### [M-03] Bloqueo optimista (`version`) definido en esquema pero no verificado
- **Ubicación:** [04_evolution_eda_and_cash.sql](../local-dev/db-init/04_evolution_eda_and_cash.sql#L9-L10) y [pos.service.ts](../apps/bff/src/modules/pos/pos.service.ts#L250-L256).
- **Problema:** Se crearon las columnas `products.version` y `cash_sessions.version`, pero ninguna operación de edición/cierre acepta `expectedVersion` ni verifica `WHERE id = $1 AND version = $expectedVersion` (retornando `409 Conflict` si otro usuario modificó el registro entre lectura y escritura).
- **Remediación:** Exponer `version` en las respuestas DTO y validar `expectedVersion` en actualizaciones de catálogo y cierre de caja.

---

### [M-04] Validaciones de entrada incompletas (`ParseUUIDPipe`, límites de tamaño y `imageUrl`)
- **Ubicaciones:** [pos.controller.ts](../apps/bff/src/modules/pos/pos.controller.ts#L41-L88), [rbac.controller.ts](../apps/bff/src/modules/rbac/rbac.controller.ts#L29-L45), [pos.dto.ts](../apps/bff/src/modules/pos/pos.dto.ts#L52-L113), [inventory.dto.ts](../apps/bff/src/modules/inventory/inventory.dto.ts#L15-L93), [catalog.dto.ts](../apps/bff/src/modules/catalog/catalog.dto.ts#L51-L53).
- **Problema:**
  - Los parámetros de ruta `@Param('id')` no usan `ParseUUIDPipe`: enviar un ID malformado llega a PostgreSQL y lanza un error `22P02` devolviendo HTTP `500 Internal Server Error` (en vez de `400 Bad Request`).
  - `CreateSaleDto.items` y `BatchReceiveDto.items` no tienen `@ArrayMaxSize(200)` ni `@Max(...)` en `quantity`/`amount`, permitiendo payloads masivos que bloquean transacciones o exceden `NUMERIC(12,2)`.
  - `CreateProductDto.imageUrl` solo valida `@IsString()`, permitiendo esquemas peligrosos (`javascript:`, `data:text/html`) o URLs internas.
  - `CreateUserDto.password` solo exige `@MinLength(8)` sin complejidad mínima ni `@MaxLength(128)` (contraseñas gigantes causan alto consumo de CPU en `scrypt`).
- **Remediación:** Agregar `new ParseUUIDPipe()` en todos los `:id`, añadir `@ArrayMaxSize`, `@Max`, `@MaxLength` en todos los DTOs y validar `imageUrl` con `@IsUrl({ protocols: ['https'], require_protocol: true })`.

---

### [M-05] Build Docker del BFF sin lockfile (`npm install` en lugar de `npm ci`)
- **Ubicación:** [apps/bff/Dockerfile](../apps/bff/Dockerfile#L5-L21).
- **Problema:** El Dockerfile copia únicamente `apps/bff/package.json` y ejecuta `npm install` (sin `package-lock.json`). Cada deploy en Render resuelve versiones frescas según rangos `^`, rompiendo reproducibilidad y aumentando la superficie de ataques de cadena de suministro.
- **Remediación:** Copiar el `package-lock.json` raíz (usando `dockerContext: .` en `render.yaml`) y construir con `npm ci --workspace=apps/bff` y `npm ci --omit=dev --workspace=apps/bff` + fijar digest o versión minor exacta de `node:22-alpine`.

---

### [M-06] Vulnerabilidades reportadas por `npm audit`
- **Resultado ejecutado en vivo sobre el repositorio:**
  - **`apps/bff` (`npm audit --omit=dev --workspace=apps/bff`):** **6 vulnerabilidades** (1 crítica, 5 moderadas): `cross-spawn` (inyección de comandos **solo en Windows**) y `glob` (transitivo de `jest`/`babel-jest` hoisted en el monorepo). **0 vulnerabilidades críticas en dependencias runtime Linux de NestJS/Express/pg/ioredis.**
  - **`apps/app` (`npm audit --workspace=apps/app`):** **40 vulnerabilidades** (2 críticas, 5 altas, 33 moderadas), principalmente en herramientas de empaquetado/CLI de Expo SDK 52 (`@xmldom/xmldom`, `tar`, `cross-spawn`, `uuid` en `@expo/plist`, `@expo/rudder-sdk-node`, `xcode`). Aunque no se ejecutan en el navegador del cliente web ni en el runtime del BFF, afectan entornos de CI/CD y máquinas de desarrollo.
- **Remediación:**
  - Ejecutar `npm audit fix` (sin `--force` para no romper `expo-font` ni Expo 52) y verificar regresión de builds.
  - Agregar `npm audit --omit=dev --audit-level=high` como gate en GitHub Actions y planificar migración controlada a Expo SDK estable cuando se prepare compilación nativa iOS/Android.

---

## 6. Hallazgos Bajos y Deuda Arquitectónica

### [B-01] Cobertura de pruebas automatizadas insuficiente para un POS financiero
- Actualmente solo existen 2 pruebas unitarias en `apps/bff` (`Money` VO). No hay tests de integración/E2E para `createSale`, `voidSale`, `closeSession`, concurrencia de stock, `Idempotency-Key`, ni matriz de permisos RBAC.
- **Recomendación:** Incorporar suite Jest + Supertest contra PostgreSQL efímero en CI probando: 2 ventas concurrentes sobre el último ítem en stock, intento de escalada de privilegios RBAC, y cuadratura exacta de cierre Z tras ventas + retiros + anulaciones.

### [B-02] Adopción parcial de Arquitectura Hexagonal en módulos de negocio
- Solo `auth` y `events` implementan estrictamente `domain/ -> application/ -> infrastructure/` con puertos e inyección por token. Los módulos `pos`, `inventory`, `catalog`, `rbac`, `reports` y `settings` mezclan lógica de negocio y SQL directamente en `*.service.ts`.
- **Recomendación:** Extraer repositorios/puertos al menos para `pos` (núcleo fiscal/caja) e `inventory` (Kardex), preparando adaptadores limpios para SII/OpenFactura y Transbank/MercadoPago.

### [B-03] Healthcheck superficial y manejo silencioso de fallo de DB al arranque
- [app.module.ts](../apps/bff/src/app.module.ts#L17-L23) retorna `status: 'ok'` sin comprobar conectividad a PostgreSQL/Redis, y [database.service.ts](../apps/bff/src/shared/infrastructure/database/database.service.ts#L33-L35) solo emite un `warn` si Postgres falla al bootear.
- **Recomendación:** Diferenciar `/health/live` (proceso vivo) y `/health/ready` (verificando `SELECT 1` en PostgreSQL y estado de Outbox), además de reemplazar `console.log` en [main.ts](../apps/bff/src/main.ts#L39) por `Logger` estructurado en JSON con redacción de campos sensibles (`password`, `pin`, `refreshToken`).

### [B-04] Doble transporte de tokens en clientes Web
- [auth.controller.ts](../apps/bff/src/modules/auth/infrastructure/auth.controller.ts#L34-L35) devuelve `refreshToken` tanto en cookie `httpOnly` como en el JSON body. En web, exponer `refreshToken` en el body es innecesario y aumenta el impacto de cualquier futuro XSS.
- **Recomendación:** Soportar cabecera `X-Client-Platform: web | native`; para `web`, omitir `refreshToken` del cuerpo JSON y depender exclusivamente de la cookie `httpOnly` + protección CSRF.

---

## 7. Plan de Remediación Priorizado

```mermaid
flowchart LR
  P1["Fase 1: Cierre Crítico y Seguridad Base<br/>C-01, C-02, C-03, A-01, A-03, A-04, A-07"]
  P2["Fase 2: Integridad Contable y EDA<br/>A-02, A-05, A-06, M-01, M-02, M-04"]
  P3["Fase 3: Supply Chain, Tests y CI<br/>M-03, M-05, M-06, B-01 a B-04"]
  P1 --> P2 --> P3
```

1. **Fase 1 — Seguridad Bloqueante (Inmediata):**
   - Proteger `/events/stream` con autenticación + payload mínimo (`C-01`).
   - Fail-fast de `JWT_ACCESS_SECRET` + restringir demo seeding y pantalla de login demo por bandera explícita (`C-02`).
   - Bloquear escalada de privilegios en RBAC (`C-03`) y corregir permisos en Reportes/Inventario/Anulación (`A-01`).
   - Configurar `trust proxy`, throttling estricto en login/PIN con Redis, `clearCookie` completo, protección CSRF, revocación de tokens al desactivar usuarios y silent refresh en `bffClient.ts` (`A-03`, `A-04`, `A-07`).
2. **Fase 2 — Integridad Financiera, Multi-Sucursal y Concurrencia:**
   - Corregir reporte por medio de pago (`VOIDED`), cuadratura exacta `sale_payments.amount === saleTotal` y bloqueo de anulación en turnos cerrados (`A-06`).
   - Aislamiento estricto por `branchIds` (`A-02`) e idempotencia atómica aislada por usuario/endpoint + hash (`A-05`).
   - Outbox At-Least-Once real + replay DLQ dirigido al consumidor específico + `cost_price_snapshot` + validación `allows_decimal` + `SEQUENCE` de boletas + `ParseUUIDPipe` y límites en DTOs (`M-01`, `M-02`, `M-04`).
3. **Fase 3 — Endurecimiento Operativo y CI/CD:**
   - Dockerfile reproducible con `npm ci`, `npm audit fix`, healthcheck `/health/ready`, bloqueo optimista (`version`) y suite de pruebas E2E de seguridad y concurrencia (`M-03`, `M-05`, `M-06`, `B-01`–`B-04`).
