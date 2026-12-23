# Kora POS — Plataforma POS & Bodega (BFF-First)

Plataforma **BFF-First** multiplataforma para bazar, minimarket o supermercado, construida con **PostgreSQL 16 en 3ra Forma Normal (3NF)**, **NestJS 11 (Arquitectura Hexagonal + EDA Outbox/PubSub/DLQ)**, **Redis 7**, **Expo (Web, iOS y Android)** con Design System estilo **Apple HIG** (Claro/Oscuro, Dynamic Type y Alto Contraste) y despliegue reproducible con **Docker Compose** (`kora-pos`) y **Render**.

## Estructura del Monorepo

- [`apps/bff/`](apps/bff/) — Backend for Frontend en NestJS (Arquitectura Hexagonal, RBAC granular con jerarquía anti-escalada, sesiones `scrypt` + rotación de refresh tokens, revocación en vivo por `token_version`, protección anti-CSRF, rate limiting en Redis, Transactional Outbox + DLQ + SSE autenticado por ticket, Kardex inmutable y transacciones ACID con `SELECT ... FOR UPDATE`).
- [`apps/app/`](apps/app/) — Cliente multiplataforma Expo (Web, iOS, Android) con flujo de Caja Barcode-First (EAN-13 / PLU / balanza GS1 + lector USB HID), pagos mixtos, movimientos de gaveta, cuadratura de tarjetas, Bodega guiada para principiantes, Dashboard de Reportes/DLQ y Panel de Ajustes + RBAC.
- [`local-dev/`](local-dev/) — `docker-compose.yml` (`name: kora-pos`: `kora-pos-postgres`, `kora-pos-redis`, `kora-pos-bff`, `kora-pos-adminer`) y migraciones SQL (`01` a `05`) en `db-init/`.
- [`.github/workflows/security-and-ci.yml`](.github/workflows/security-and-ci.yml) — Pipeline automático de seguridad y calidad (Gitleaks secret scanning, guardrails estáticos, typecheck, build, 15 pruebas de seguridad/integridad y auditoría de dependencias).
- [`docs/`](docs/) — Documentación de arquitectura y auditoría de seguridad:
  - [Propuesta de Arquitectura Base (3NF + Hexagonal + BFF-First)](docs/architecture-proposal.md)
  - [Evolución Arquitectónica (EDA Outbox/PubSub/DLQ, Barcode-First y Caja Real)](docs/architecture-evolution-eda.md)
  - [Auditoría Exhaustiva de Seguridad, Integridad y Plan de Remediación](docs/security-and-code-audit.md)

## Arranque Rápido Local

```bash
# 1. Instalar dependencias del monorepo
npm ci

# 2. Crear archivos .env locales desde los templates (no se versionan en Git)
cp local-dev/.env.example local-dev/.env
cp apps/bff/.env.example apps/bff/.env
# Edita los valores CHANGE_ME_* (genera llaves con: openssl rand -hex 32)

# 3. Levantar PostgreSQL (3NF + migraciones 01..05), Redis y BFF en Docker (stack kora-pos)
npm run docker:up

# 4. Levantar interfaz Web POS (o usa --ios / --android)
npm run dev:web
```

## Pruebas y Verificación

```bash
# Typecheck, build y suite de seguridad/integridad del BFF
npm run typecheck --workspace=apps/bff
npm run build --workspace=apps/bff
npm run test --workspace=apps/bff

# Typecheck y compilación Web estática
npm run typecheck --workspace=apps/app
EXPO_NO_TELEMETRY=1 npm run build:web --workspace=apps/app
```

## Bootstrap de Usuarios (Sin contraseñas hardcodeadas)

- **Producción:** define `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` (y opcionalmente `INITIAL_ADMIN_PIN`) en variables de entorno seguras antes del primer arranque (`ALLOW_DEMO_SEED=false`).
- **Desarrollo local:** define `ALLOW_DEMO_SEED=true`, `DEMO_SEED_PASSWORD` y `DEMO_SEED_PIN` en `local-dev/.env` para crear automáticamente los perfiles de prueba (`admin`, `supervisor`, `cajero1`, `bodega1`).
